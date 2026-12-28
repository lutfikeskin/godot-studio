# Only mounted in the transient Web pack. No access to the editor or disk.
extends Node

const Probe = preload("res://__studio/scene_probe.gd")
const LIMIT := 1000000.0

var transport: JavaScriptObject
var callback: JavaScriptObject
var current: Node
var run := ""
var preview := true
var selected := ""
var available := {}
var edits: Array[Dictionary] = []
var point := Vector2.INF
var held := {}
var eye: Camera3D
var game_camera: Camera3D
var saved_canvas := Transform2D.IDENTITY
var pivot := Vector3.ZERO
var radius := 6.0
var ready_for_picks := false
var samples: Array[float] = []
var previous := 0
var focused := true
var marker: Node2D
var tree_dirty := false
var refresh_after := 0

func _ready() -> void:
    process_mode = Node.PROCESS_MODE_ALWAYS
    get_tree().paused = true
    # A sibling overlay, not a child of the scene being inspected. It never
    # participates in GUI picking, physics queries or the scene snapshot.
    var layer := CanvasLayer.new()
    layer.layer = 120
    add_child(layer)
    marker = Node2D.new()
    layer.add_child(marker)
    marker.draw.connect(mark)
    get_tree().tree_changed.connect(queue_tree)
    transport = JavaScriptBridge.get_interface("StudioTransport")
    callback = JavaScriptBridge.create_callback(receive)
    transport.bind(callback)
    RenderingServer.frame_post_draw.connect(sample)

func sample() -> void:
    var now := Time.get_ticks_usec()
    if previous:
        samples.append((now - previous) * 0.001)
    previous = now
    if samples.size() >= 20:
        samples.sort()
        var total: float = samples.reduce(func(a,b):return a+b,0.0)
        emit({"type":"metrics","fps":roundi(20000.0/maxf(total,1.0)),"p95":snappedf(samples[18],0.1)})
        samples.clear()

func emit(packet: Dictionary) -> void:
    transport.send(JSON.stringify(packet))

func queue_tree() -> void:
    # Coalesce procedural changes, including renames and sibling reorders.
    tree_dirty = true

func _physics_process(_dt: float) -> void:
    var scene := get_tree().current_scene
    if not scene:
        return
    if not is_instance_valid(current) or current != scene:
        begin_scene(scene,str(transport.token))
        return
    if preview and point.is_finite():
        var hit := Probe.pick(scene,point,eye)
        point = Vector2.INF
        selected = hit.node.instance if hit.status=="hit" else ""
        publish(hit.status)
    elif tree_dirty and Time.get_ticks_msec() >= refresh_after:
        publish()

func begin_scene(scene: Node, token: String) -> void:
    # This autoload outlives a PackedScene change. An old Inspect camera must
    # never become the new scene's game camera or mask a 2D view.
    if is_instance_valid(eye):
        eye.clear_current(true)
        eye.get_parent().remove_child(eye)
        eye.queue_free()
    eye = null
    game_camera = null
    if not run.is_empty() and preview and not get_viewport().get_camera_2d():
        get_viewport().canvas_transform = Transform2D.IDENTITY
    current = scene
    selected = ""
    held.clear()
    edits.clear()
    run = token + ":" + str(scene.get_instance_id())
    point = Vector2.INF
    if preview:
        inspect()
    publish()

func publish(status: String = "") -> void:
    if not is_instance_valid(current) or current != get_tree().current_scene:
        return
    tree_dirty = false
    refresh_after = Time.get_ticks_msec() + 250
    var snapshot := Probe.snapshot(current,run)
    var items := []
    available.clear()
    for info in snapshot.nodes:
        available[info.instance] = info.path
        var item := {
            "id":info.instance, "path":info.path, "type":info.type, "name":info.name,
            "parent":info.parent, "script":info.script, "source":info.scene, "controller":info.controller,
            "layer":info.layer, "owner":info.owner, "origin":info.instance_root,
            "links":info.links, "relative":info.within_scene, "runtimeOnly":info.runtimeOnly
        }
        if info.has("visible"):
            item["visible"] = info.visible
        if info.has("world"):
            item["position"] = info.world
            item["local"] = info.local
        if info.has("canvas_quad"):
            var quad: Array = info.canvas_quad
            var rect := Rect2(Vector2(quad[0][0],quad[0][1]),Vector2.ZERO)
            for p in quad:
                rect = rect.expand(Vector2(p[0],p[1]))
            item["rect"] = [rect.position.x,rect.position.y,rect.size.x,rect.size.y]
        items.append(item)
    if selected and not available.has(selected):
        selected = ""
        status = "gone"
    emit({"type":"scene","mode":"inspect" if preview else "play","run":run,"frame":snapshot.frame,
        "resource":snapshot.scene,"items":items,"selected":selected,"truncated":snapshot.truncated,
        "undo":not edits.is_empty(),"status":status,"camera":"3d" if is_instance_valid(eye) else "2d"})

func resolve_target(id: String) -> Node:
    if not available.has(id) or not id.is_valid_int() or not is_instance_valid(current):
        return null
    var node := instance_from_id(id.to_int()) as Node
    if not is_instance_valid(node) or not node.is_inside_tree() or str(node.get_path())!=available[id]:
        return null
    if current != get_tree().current_scene or not Probe._belongs(current,node):
        return null
    return node

func clear_actions() -> void:
    for action in InputMap.get_actions():
        if Input.is_action_pressed(action):
            Input.action_release(action)

func receive(args: Array) -> void:
    if args.size()!=1 or not args[0] is String:
        return
    var msg = JSON.parse_string(args[0])
    if not msg is Dictionary:
        return
    if msg.get("op") in ["blur","resume"]:
        focused = msg.op=="resume"
        held.clear()
        if not focused:
            point = Vector2.INF
            clear_actions()
        return
    if not is_instance_valid(current) or current!=get_tree().current_scene or msg.get("run")!=run:
        return
    var id := str(msg.get("id",""))
    if msg.get("op")=="mode":
        held.clear()
        point = Vector2.INF
        clear_actions()
        if preview and id=="play":
            restore()
            preview = false
            get_tree().paused = false
        elif not preview and id=="inspect":
            preview = true
            inspect()
        publish()
        return
    if not preview:
        return
    var target := resolve_target(id)
    match msg.get("op"):
        "select":
            point = Vector2.INF
            selected = id if target else ""
        "set":
            if not target or id!=selected or not (target is Node2D or target is Node3D):
                return
            var axis := ["x","y","z"].find(msg.get("axis"))
            var value = msg.get("value")
            if axis < 0 or (axis == 2 and target is Node2D) or typeof(value) not in [TYPE_FLOAT,TYPE_INT] or not is_finite(value) or absf(value)>LIMIT:
                return
            var pos = target.global_position
            var before: float = pos[axis]
            var expected = msg.get("expected")
            # Quantize the JSON coordinate to the project's real_t precision.
            if typeof(expected) not in [TYPE_FLOAT,TYPE_INT] or not is_finite(expected) or Vector2(expected,0).x != before:
                publish("conflict")
                return
            var saved_path: String = available[id]
            pos[axis] = value
            target.global_position = pos
            if not is_instance_valid(resolve_target(id)):
                publish("gone")
                return
            var after: float = target.global_position[axis]
            if after != before:
                edits.push_back({"id":id,"path":saved_path,"axis":axis,"old":before,"after":after})
                if edits.size()>30:
                    edits.pop_front()
        "undo":
            if edits.is_empty():
                return
            var entry: Dictionary = edits.pop_back()
            var last := resolve_target(entry.id)
            if not last or available[entry.id]!=entry.path:
                publish("gone")
                return
            var position_now = last.global_position
            if position_now[entry.axis] != entry.after:
                publish("conflict")
                return
            position_now[entry.axis] = entry.old
            last.global_position = position_now
            selected = entry.id
        "home":
            center()
        "focus":
            var node := resolve_target(selected)
            if is_instance_valid(eye) and node is Node3D:
                pivot = node.global_position
                eye.global_position = pivot+eye.global_basis.z*radius
            elif node is Node2D and not is_instance_valid(eye):
                var tr := get_viewport().canvas_transform
                tr.origin = get_viewport().get_visible_rect().get_center() - tr.basis_xform(node.global_position)
                get_viewport().canvas_transform = tr
            else:
                return
        _:
            return
    publish()

func inspect() -> void:
    get_tree().paused = true
    saved_canvas = get_viewport().canvas_transform
    game_camera = get_viewport().get_camera_3d()
    if is_instance_valid(game_camera):
        eye = Camera3D.new()
        eye.projection = game_camera.projection
        eye.keep_aspect = game_camera.keep_aspect
        eye.fov = game_camera.fov
        eye.cull_mask = game_camera.cull_mask
        eye.near = game_camera.near
        eye.far = game_camera.far
        eye.environment = game_camera.environment
        eye.attributes = game_camera.attributes
        add_child(eye)
        eye.make_current()
    elif current is Node3D:
        # A reusable PackedScene often has meshes but no playable camera.
        # Supply an Inspect-only view without attaching it to the game.
        eye = Camera3D.new()
        add_child(eye)
        eye.make_current()
    center()
    ready_for_picks = true

func center() -> void:
    get_viewport().canvas_transform = saved_canvas
    if is_instance_valid(eye) and is_instance_valid(game_camera):
        eye.size = game_camera.size
        eye.global_transform = game_camera.global_transform
        radius = maxf(eye.global_position.length(),3.0)
        pivot = eye.global_position - eye.global_basis.z * radius
    elif is_instance_valid(eye) and current is Node3D:
        pivot = current.global_position
        radius = 6.0
        eye.global_position = pivot + Vector3(2,2,5).normalized()*radius
        eye.look_at(pivot)

func restore() -> void:
    ready_for_picks = false
    get_viewport().canvas_transform = saved_canvas
    if is_instance_valid(eye):
        if is_instance_valid(game_camera):
            game_camera.make_current()
        eye.queue_free()
        eye = null
    edits.clear()

func _input(event: InputEvent) -> void:
    if not preview or not ready_for_picks or not focused:
        return
    var view := get_viewport()
    if event is InputEventKey and not event.echo:
        var key: int = event.physical_keycode if event.physical_keycode else event.keycode
        if event.pressed:
            held[key] = true
        else:
            held.erase(key)
        view.set_input_as_handled()
    elif event is InputEventMouseButton:
        if event.pressed:
            if event.button_index==MOUSE_BUTTON_LEFT:
                point = event.position
            elif event.button_index in [MOUSE_BUTTON_WHEEL_UP,MOUSE_BUTTON_WHEEL_DOWN]:
                var factor := 1.1 if event.button_index==MOUSE_BUTTON_WHEEL_UP else 1.0/1.1
                if is_instance_valid(eye):
                    if eye.projection==Camera3D.PROJECTION_ORTHOGONAL:
                        eye.size = clampf(eye.size/factor,0.1,10000.0)
                    else:
                        radius = clampf(radius/factor,0.1,10000.0)
                        eye.global_position = pivot + eye.global_basis.z * radius
                else:
                    var tr := view.canvas_transform
                    if 0.03<tr.get_scale().x*factor and tr.get_scale().x*factor<50.0:
                        tr = tr.scaled(Vector2.ONE*factor)
                        tr.origin += event.position*(1.0-factor)
                        view.canvas_transform = tr
        view.set_input_as_handled()
    elif event is InputEventMouseMotion:
        var middle: bool = bool(event.button_mask & MOUSE_BUTTON_MASK_MIDDLE)
        var right: bool = bool(event.button_mask & MOUSE_BUTTON_MASK_RIGHT)
        if is_instance_valid(eye) and (middle or right):
            if middle and event.shift_pressed:
                pivot += (-eye.global_basis.x*event.relative.x+eye.global_basis.y*event.relative.y)*radius*0.0016
            else:
                eye.rotation.y -= event.relative.x * 0.006
                eye.rotation.x = clampf(eye.rotation.x-event.relative.y*0.006,-1.55,1.55)
                if right:
                    pivot = eye.global_position-eye.global_basis.z*radius
            eye.global_position = pivot+eye.global_basis.z*radius
        elif middle:
            var tr := view.canvas_transform
            tr.origin += event.relative
            view.canvas_transform = tr

func mark() -> void:
    if not preview or selected.is_empty():
        return
    var node := resolve_target(selected)
    if not node or node.get_viewport()!=get_viewport():
        return
    var accent := Color(0.50,1.0,0.82)
    var shadow := Color(0.03,0.11,0.17,0.84)
    var center_point: Vector2
    if node is Control and node.is_visible_in_tree():
        var size: Vector2 = node.size
        var tr: Transform2D = node.get_global_transform_with_canvas()
        var points := PackedVector2Array([tr.origin,tr*Vector2(size.x,0),tr*size,tr*Vector2(0,size.y),tr.origin])
        marker.draw_polyline(points,shadow,4.0,true)
        marker.draw_polyline(points,accent,1.6,true)
        return
    elif node is Node2D and node.is_visible_in_tree():
        center_point = node.get_global_transform_with_canvas().origin
    elif node is Node3D and node.is_visible_in_tree() and is_instance_valid(eye):
        if eye.is_position_behind(node.global_position):
            return
        center_point = eye.unproject_position(node.global_position)
    else:
        return
    marker.draw_circle(center_point,10.0,shadow,false,4.0,true)
    marker.draw_circle(center_point,10.0,accent,false,1.7,true)
    marker.draw_circle(center_point,2.0,accent,true,-1,true)

func _process(dt: float) -> void:
    if marker.visible or (preview and not selected.is_empty()):
        marker.visible = preview and not selected.is_empty()
        marker.queue_redraw()
    if preview and is_instance_valid(eye) and not held.is_empty():
        var move := Vector3(float(held.has(KEY_D))-float(held.has(KEY_A)),0,float(held.has(KEY_S))-float(held.has(KEY_W)))
        pivot += eye.global_basis * move.normalized() * minf(dt,0.05) * 6.0
        eye.global_position = pivot+eye.global_basis.z*radius
