# Only mounted in the transient Web pack. No access to the editor or disk.
extends Node

const Probe = preload("res://__studio/scene_probe.gd")
const Gizmo = preload("res://__studio/move_gizmo.gd")
const LIMIT := 1000000.0

var transport: JavaScriptObject
var callback: JavaScriptObject
var current: Node
var run := ""
var preview := true
var selected := ""
var available := {}
var moves := preload("res://__studio/position_tool.gd").new()
var flying := false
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
var outline := preload("res://__studio/outline.gd").new()
var force_reset := true
var last_detail := {}
var last_values := {}
var last_changes := {}
var check_changes_at := 0
var poll_at := 0
var raised_tick_rate := false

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
    moves.dragging.connect(func(active:bool):emit({"type":"drag","active":active}))
    get_tree().tree_changed.connect(queue_tree)
    get_tree().node_renamed.connect(outline.renamed)
    get_tree().node_added.connect(outline.renamed)
    get_tree().node_removed.connect(outline.renamed)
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
    transport.send(JSON.stringify(packet,"",false))

func queue_tree() -> void:
    # Coalesce procedural changes, including renames and sibling reorders.
    tree_dirty = true

func _physics_process(_dt: float) -> void:
    var scene := get_tree().current_scene
    if not is_instance_valid(scene) or not scene.is_inside_tree():
        return
    if not is_instance_valid(current) or current != scene:
        begin_scene(scene,str(transport.token))
        return
    if moves.active():
        if not tree_dirty:
            return
        moves.cancel()
    if preview and point.is_finite():
        var hit := Probe.pick(scene,point,eye)
        point = Vector2.INF
        selected = hit.node.instance if hit.status=="hit" else ""
        publish(hit.status,hit.get("node",{}))
    elif tree_dirty:
        if Time.get_ticks_msec() >= refresh_after:
            publish()
    elif preview and Time.get_ticks_msec()>=poll_at:
        # Always-processing scripts can change a transform while paused.
        # Check only the selection at 4 Hz. A full ledger can contain many
        # guarded materials, so refresh it less often. Mutations, mode
        # changes, Quote and Revert always obtain fresh engine data.
        var now := Time.get_ticks_msec()
        poll_at = now+250
        var changed := false
        if selected:
            var target := resolve_target(selected)
            if not target:
                publish()
                return
            var detail := describe_current(target)
            var fields := moves.inspect_values(target)
            changed = detail!=last_detail or fields!=last_values
            last_detail = detail
            last_values = fields
        if now>=check_changes_at and last_changes.has("rows") and not last_changes.rows.is_empty():
            var snapshot := moves.changes(current)
            if snapshot!=last_changes:
                changed = true
                last_changes = snapshot
            check_changes_at = now+1000
        if changed:
            send_scene("",[last_detail] if selected else [])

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
    force_reset = true
    selected = ""
    held.clear()
    # Play keeps history on this run; changing scenes retires both stacks.
    moves.reset()
    flying = false
    run = token + ":" + str(scene.get_instance_id()) + ":" + str(outline.revision+1)
    point = Vector2.INF
    if preview:
        inspect()
    publish()

func as_item(info: Dictionary, node: Node = null) -> Dictionary:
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
        if node and not moves.editable(node):
            item["readOnly"] = true
    if info.has("canvas_quad"):
        var quad: Array = info.canvas_quad
        var rect := Rect2(Vector2(quad[0][0],quad[0][1]),Vector2.ZERO)
        for p in quad:
            rect = rect.expand(Vector2(p[0],p[1]))
        item["rect"] = [rect.position.x,rect.position.y,rect.size.x,rect.size.y]
    return item

func describe_current(node: Node) -> Dictionary:
    return as_item(Probe.describe(current,node),node)

func branch(kind:String) -> void:
    emit({"type":"branch","run":run,"outline":outline.envelope(kind)})

func send_scene(status:String, items:Array, kind:String="state", request:int=0, child_count:int=0, partial:bool=false, checked:int=0) -> void:
    var packet := {"type":"scene","mode":"inspect" if preview else "play","run":run,"frame":Engine.get_process_frames(),
        "resource":current.scene_file_path,"items":items,"selected":selected,"truncated":partial,
        "undo":not moves.edits.is_empty(),"redo":not moves.future.is_empty(),"move":moves.enabled,"status":status,"camera":"3d" if is_instance_valid(eye) else "2d",
        "outline":outline.envelope(kind),"request":request,"childCount":child_count}
    if kind=="state" and preview and selected and not last_values.is_empty():
        packet["inspector"] = last_values
    if kind=="state" and preview:
        if last_changes.has("rows") and (last_changes.overflow or not last_changes.rows.is_empty()):
            packet["changes"] = last_changes
        if checked>0:
            packet["changeRequest"] = checked
    emit(packet)

func publish(status:String="",hit:Dictionary={},checked:int=0) -> void:
    if not is_instance_valid(current) or current!=get_tree().current_scene:
        return
    var changed := tree_dirty or force_reset or outline.scene!=current
    if changed:
        outline.restart(current,available,force_reset or available.size()>24000)
        tree_dirty = false
        force_reset = false
        refresh_after = Time.get_ticks_msec()+250
    var items := []
    if selected:
        var target := instance_from_id(selected.to_int()) as Node
        if not is_instance_valid(target) or not target.is_inside_tree() or not Probe._belongs(current,target):
            selected = ""
            status = "gone"
        elif not outline.focus(target,available):
            selected = ""
            status = "deep"
        else:
            items.append(as_item(hit,target) if hit.get("instance","")==selected else describe_current(target))
    last_detail = items[0] if items else {}
    last_values = moves.inspect_values(resolve_target(selected) if preview and selected else null)
    poll_at = Time.get_ticks_msec()+250
    last_changes = moves.changes(current) if preview else {}
    check_changes_at = Time.get_ticks_msec()+1000
    send_scene(status,items,"state",0,0,false,checked)

func capture_quote(target:Node, request:int) -> void:
    var detail := Probe.describe(current,target)
    var items := [as_item(detail)]
    var parent := target
    while parent!=current and items.size()<=128:
        parent = parent.get_parent()
        items.append(describe_current(parent))
    for i in mini(12,target.get_child_count()):
        items.append(describe_current(target.get_child(i)))
    # Nested instances may match their own ancestor or child. Keep the
    # family entry in wire order and reserve peer slots for other IDs.
    var family := {}
    for item in items:
        family[item.id] = true
    var matches := outline.peers(detail,family)
    for peer in matches.nodes:
        items.append(describe_current(peer))
    send_scene("",items,"quote",request,target.get_child_count(),matches.partial)

func advance_catalog() -> void:
    if tree_dirty or not is_instance_valid(current) or current!=get_tree().current_scene:
        return
    if outline.total!=-1 and not outline.requested:
        return
    var kind := outline.advance(available)
    if kind=="invalid":
        force_reset = true
        tree_dirty = true
    elif kind:
        branch(kind)

func resolve_target(id: String) -> Node:
    if not available.has(id):
        return null
    return exact(id,available[id])

func exact(id:String,path:String) -> Node:
    if not id.is_valid_int() or not is_instance_valid(current):
        return null
    var node := instance_from_id(id.to_int()) as Node
    if not is_instance_valid(node) or not node.is_inside_tree() or str(node.get_path())!=path:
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
    if not msg is Dictionary or not msg.get("op") is String:
        return
    if msg.get("op")=="cancel" and preview:
        flying = false
        held.clear()
        if moves.cancel():
            publish(moves.status)
        point = Vector2.INF
        return
    if msg.get("op") in ["blur","resume"]:
        focused = msg.op=="resume"
        held.clear()
        if not focused:
            flying = false
            if preview and moves.cancel():
                publish(moves.status)
            point = Vector2.INF
            clear_actions()
        return
    # Never retarget a delayed command after reload_current_scene. The host
    # can issue a new pause for the next run once it sees the replacement.
    if run.is_empty() or not msg.get("run") is String or msg.run!=run:
        return
    if not is_instance_valid(current) or current!=get_tree().current_scene or not current.is_inside_tree():
        return
    var op = msg.get("op")
    # A placement query must never cancel a live gizmo drag, even on stale input.
    if op=="place_point":
        place_point(msg)
        return
    var id := str(msg.get("id",""))
    if op not in ["index","page"] and moves.active():
        moves.cancel()
        if op not in ["mode","sync"]:
            publish("stale")
            return
    if op=="sync":
        force_reset = true
        publish()
        return
    if op!="mode" and (tree_dirty or msg.get("rev")!=outline.revision):
        if op in ["select","set","property","quote","undo","redo","move","revert","check_changes"]:
            point = Vector2.INF
            publish("stale")
        return
    if op=="index":
        outline.requested = not outline.indexed
        return
    if op=="page":
        var parent := resolve_target(id)
        var offset = msg.get("offset")
        if parent and available[id]==msg.get("path") and typeof(offset) in [TYPE_FLOAT,TYPE_INT] and offset>=0 and offset<parent.get_child_count():
            outline.page(parent,int(offset),available)
            branch("page")
        return
    if op=="mode":
        flying = false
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
            if not tree_dirty and not force_reset:
                outline.refresh_scripts(available)
        publish()
        return
    if not preview:
        return
    var target := resolve_target(id)
    if op in ["select","quote","set","property"] and (not target or available.get(id)!=msg.get("path")):
        publish("gone")
        return
    match op:
        "quote":
            if id==selected and msg.has("request"):
                capture_quote(target,int(msg.request))
            else:
                publish("stale")
            return
        "select":
            point = Vector2.INF
            selected = id if target else ""
            if msg.get("frame")==true:
                frame_target(target)
        "move":
            if id in ["on","off"]:
                moves.enabled = id=="on"
        "set":
            if not target or id!=selected or not (target is Node2D or target is Node3D):
                return
            var axis := ["x","y","z"].find(msg.get("axis"))
            var value = msg.get("value")
            if axis < 0 or (axis == 2 and target is Node2D) or typeof(value) not in [TYPE_FLOAT,TYPE_INT] or not is_finite(value) or absf(value)>LIMIT:
                return
            var expected = msg.get("expected")
            if typeof(expected) not in [TYPE_FLOAT,TYPE_INT]:
                publish("conflict")
                return
            moves.set_axis(target,axis,value,expected)
            publish(moves.status)
            return
        "property":
            if id!=selected:
                publish("stale")
                return
            moves.set_property_value(target,msg)
            publish(moves.status)
            return
        "check_changes":
            var request = msg.get("request")
            if valid_serial(request):
                publish("",{},int(request))
            return
        "revert":
            if not valid_serial(msg.get("key")) or not valid_serial(msg.get("stamp")):
                publish("conflict")
                return
            point = Vector2.INF
            var restored := moves.revert(current,int(msg.key),int(msg.stamp))
            if restored:
                selected = str(restored.get_instance_id())
            publish(moves.status)
            return
        "undo","redo":
            edit_history(op=="redo")
            return
        "home":
            center()
        "focus":
            frame_target(resolve_target(selected))
        _:
            return
    publish()

static func valid_serial(value: Variant) -> bool:
    return typeof(value) in [TYPE_FLOAT,TYPE_INT] and value>0 and value<=9007199254740991 and floor(value)==value

func place_point(msg: Dictionary) -> void:
    if not preview or not ready_for_picks or not get_tree().paused or flying or moves.active():
        return
    if tree_dirty or force_reset or outline.scene!=current or current.is_queued_for_deletion():
        return
    for key in msg:
        if key not in ["channel","op","run","rev","request","u","v"]:
            return
    if msg.has("channel") and (not msg.channel is String or msg.channel!="host.1"):
        return
    if not valid_serial(msg.get("rev")) or msg.rev!=outline.revision:
        return
    if not valid_serial(msg.get("request")) or msg.request>2147483647:
        return
    for value in [msg.get("u"),msg.get("v")]:
        if typeof(value) not in [TYPE_FLOAT,TYPE_INT] or not is_finite(value) or value<0 or value>1:
            return
    var reply := {"type":"placement","run":run,"rev":outline.revision,"request":msg.request}
    var local := drop_coordinates(msg.u,msg.v)
    if local.is_finite() and maxf(absf(local.x),absf(local.y))<=LIMIT:
        var x := roundf(local.x*1000.0)/1000.0
        var other := roundf(local.y*1000.0)/1000.0
        reply.point = {"x":x,"y":0,"z":other} if current is Node3D else {"x":x,"y":other}
    emit(reply)

static func valid_determinant(value: float) -> bool:
    return value!=0 and is_finite(value)

# The Web canvas fills the frame, but the game may be letterboxed. Use the
# actual Window size and final transform, including Godot's pixel rounding.
func drop_coordinates(u: float, v: float) -> Vector2:
    var view := get_tree().root
    if get_viewport()!=view or current.get_viewport()!=view or view.size.x<=0 or view.size.y<=0:
        return Vector2.INF
    var final := view.get_final_transform()
    var visible := view.get_visible_rect()
    if not visible.has_area() or not final.is_finite() or not valid_determinant(final.determinant()):
        return Vector2.INF
    var canvas := final.affine_inverse()*Vector2(u*view.size.x,v*view.size.y)
    # The global canvas transform affects 2D drawing, not the game bounds or 3D.
    var screen := view.global_canvas_transform*canvas
    # Normalized coordinates include both endpoints, unlike Rect2.has_point.
    if not screen.is_finite() or not visible.encloses(Rect2(screen,Vector2.ZERO)):
        return Vector2.INF
    if current is Node2D:
        var transform: Transform2D = current.get_global_transform_with_canvas()
        if not transform.is_finite() or not valid_determinant(transform.determinant()):
            return Vector2.INF
        return transform.affine_inverse()*canvas
    if current is Node3D and not view.disable_3d and is_instance_valid(eye) and eye==view.get_camera_3d():
        return ground_coordinates(current,(screen-visible.position)/visible.size)
    return Vector2.INF

func ground_coordinates(scene: Node3D, uv: Vector2) -> Vector2:
    if not eye.is_inside_tree() or eye.is_queued_for_deletion():
        return Vector2.INF
    if not eye.global_transform.is_finite() or not valid_determinant(eye.global_basis.determinant()):
        return Vector2.INF
    if not scene.global_transform.is_finite() or not valid_determinant(scene.global_basis.determinant()):
        return Vector2.INF
    if not is_finite(eye.near) or not is_finite(eye.far) or eye.near<=0 or eye.far<=eye.near:
        return Vector2.INF
    # Invert the camera's actual projection, including asymmetric frustum
    # offsets. Parameterize the ray by camera depth for near/far clipping.
    var projection := eye.get_camera_projection()
    if not is_finite(projection.x.x) or not is_finite(projection.y.y) or projection.x.x<=0 or projection.y.y<=0:
        return Vector2.INF
    var camera := scene.global_transform.affine_inverse()*eye.get_camera_transform()
    var x := (2.0*uv.x-1.0+projection.z.x)/projection.x.x
    var y := (1.0-2.0*uv.y+projection.z.y)/projection.y.y
    var ortho := eye.projection==Camera3D.PROJECTION_ORTHOGONAL
    var ray := Vector3.FORWARD if ortho else Vector3(x,y,-1)
    var origin := camera*Vector3(x,y,0) if ortho else camera.origin
    var direction := camera.basis*ray
    # Measure parallelism in camera space: nonuniform root scaling must
    # not turn an ordinary viewing angle into a grazing ray.
    var normal := camera.basis.transposed().y
    if not direction.is_finite() or absf(direction.y)<=0.000001*normal.length()*ray.length():
        return Vector2.INF
    var depth := -origin.y/direction.y
    if not is_finite(depth) or depth<eye.near or depth>eye.far:
        return Vector2.INF
    var hit := origin+direction*depth
    return Vector2(hit.x,hit.z)

func edit_history(redo: bool) -> void:
    point = Vector2.INF
    var node := moves.history(current,redo)
    if node:
        selected = str(node.get_instance_id())
    publish(moves.status)

# Frame bounded visible geometry rather than blindly targeting an origin
# below the floor. This never moves the game's own camera.
func frame_target(node: Node) -> void:
    if not node:
        return
    var size := get_viewport().get_visible_rect().size
    var bounds: Variant = Gizmo.bounds(node,eye)
    if is_instance_valid(eye) and node is Node3D:
        pivot = node.global_position
        var extent := 0.0
        if bounds is AABB and bounds.size.length()>0.001:
            var box: AABB = bounds.expand(node.global_position)
            pivot = box.get_center()
            extent = clampf(box.size.length()*0.5,0.1,5000.0)
            # Use actual projection scales (frustum lenses ignore fov).
            if eye.projection==Camera3D.PROJECTION_FRUSTUM:
                eye.frustum_offset = Vector2.ZERO
            var projection := eye.get_camera_projection()
            var scale_max := maxf(absf(projection.x.x),absf(projection.y.y))
            if eye.projection==Camera3D.PROJECTION_ORTHOGONAL:
                eye.size = clampf(eye.size*scale_max*extent*1.45,0.1,10000.0)
            else:
                radius = extent*1.45*sqrt(1.0+scale_max*scale_max)
        var margin := minf(extent+0.01,(eye.far-eye.near)*0.49)
        radius = clampf(radius,eye.near+margin,eye.far-margin)
        eye.global_position = pivot+eye.global_basis.z*radius
    elif node is Node2D and not is_instance_valid(eye) and not node.get_canvas_layer_node():
        var tr := get_viewport().canvas_transform
        var center_point: Vector2 = node.global_position
        if bounds is Rect2 and bounds.has_area():
            var content: Rect2 = bounds.expand(node.global_position)
            center_point = content.get_center()
            var box: Rect2 = tr * content
            var scale_to_fit: float = minf(size.x/maxf(box.size.x,1.0),size.y/maxf(box.size.y,1.0))*0.48
            var zoom := maxf(absf(tr.get_scale().x),0.001)
            tr = tr.scaled(Vector2.ONE*clampf(scale_to_fit,0.03/zoom,50.0/zoom))
        tr.origin = size*0.5 - tr.basis_xform(center_point)
        get_viewport().canvas_transform = tr

# Ray queries must stay on the physics tick. Only shorten the wait in the
# paused, isolated preview, never in Play or for a custom game tick rate.
func release_ticks() -> void:
    if raised_tick_rate and Engine.physics_ticks_per_second==120:
        Engine.physics_ticks_per_second = 60
    raised_tick_rate = false

func _exit_tree() -> void:
    release_ticks()

func inspect() -> void:
    get_tree().paused = true
    if Engine.physics_ticks_per_second==60:
        raised_tick_rate = true
        Engine.physics_ticks_per_second = 120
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
        eye.frustum_offset = game_camera.frustum_offset
        eye.global_transform = game_camera.get_camera_transform()
        radius = clampf(maxf(eye.global_position.length(),3.0),eye.near,eye.far*0.8)
        pivot = eye.global_position - eye.global_basis.z * radius
    elif is_instance_valid(eye) and current is Node3D:
        pivot = current.global_position
        radius = 6.0
        eye.global_position = pivot + Vector3(2,2,5).normalized()*radius
        eye.look_at(pivot)

func restore() -> void:
    release_ticks()
    ready_for_picks = false
    get_viewport().canvas_transform = saved_canvas
    if is_instance_valid(eye):
        if is_instance_valid(game_camera):
            game_camera.make_current()
        eye.clear_current(true)
        eye.get_parent().remove_child(eye)
        eye.queue_free()
        eye = null

func _input(event: InputEvent) -> void:
    if not preview or not ready_for_picks or not focused:
        return
    var view := get_viewport()
    if event is InputEventMouse:
        if event.is_canceled() or (event is InputEventMouseMotion and flying and not (event.button_mask & MOUSE_BUTTON_MASK_RIGHT)):
            held.clear()
            flying = false
        if event.is_canceled():
            if moves.cancel():
                publish(moves.status)
            point = Vector2.INF
            view.set_input_as_handled()
            return
        # GUI controls retain priority over gizmo handles underneath them.
        var dragging := moves.active()
        var target: Node = null
        if dragging or (not tree_dirty and not view.gui_get_hovered_control() and not point.is_finite()):
            target = resolve_target(selected)
        if dragging and tree_dirty:
            moves.cancel()
            publish("stale")
            view.set_input_as_handled()
            return
        if moves.pointer(event,target,eye):
            held.clear()
            flying = false
            point = Vector2.INF
            view.set_input_as_handled()
            if dragging and not moves.active():
                publish(moves.status if moves.status else "hit")
            return
    if event is InputEventKey and not event.echo:
        var physical: int = event.physical_keycode if event.physical_keycode else event.keycode
        var key: int = event.keycode if event.keycode else physical
        if not event.pressed:
            held.erase(physical)
        elif moves.active():
            if key==KEY_ESCAPE:
                moves.cancel()
                publish(moves.status)
        elif not tree_dirty and not event.alt_pressed:
            if event.ctrl_pressed or event.meta_pressed:
                if key==KEY_Z or key==KEY_Y:
                    edit_history(event.shift_pressed or key==KEY_Y)
            elif key==KEY_F and not flying:
                frame_target(resolve_target(selected))
            elif key==KEY_W and not flying:
                moves.enabled = true
                publish()
            elif flying:
                held[physical] = true
        view.set_input_as_handled()
    elif event is InputEventMouseButton:
        if event.button_index==MOUSE_BUTTON_RIGHT:
            flying = event.pressed and is_instance_valid(eye)
            held.clear()
        if event.pressed:
            if event.button_index==MOUSE_BUTTON_LEFT:
                point = event.position
            elif event.button_index in [MOUSE_BUTTON_WHEEL_UP,MOUSE_BUTTON_WHEEL_DOWN]:
                var amount := clampf(event.factor if event.factor>0 else 1.0,0.05,4.0)
                var factor := pow(1.1,amount if event.button_index==MOUSE_BUTTON_WHEEL_UP else -amount)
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
        var right: bool = flying and bool(event.button_mask & MOUSE_BUTTON_MASK_RIGHT)
        if is_instance_valid(eye) and (middle or right):
            if middle and event.shift_pressed:
                var screen := view.get_visible_rect().size
                var projection := eye.get_camera_projection()
                var depth := 1.0 if eye.projection==Camera3D.PROJECTION_ORTHOGONAL else radius
                var units: Vector2 = (event.relative*2.0*depth)/(screen*Vector2(projection.x.x,projection.y.y))
                if units.is_finite():
                    pivot += -eye.global_basis.x*units.x+eye.global_basis.y*units.y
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
    if node is Control and node.is_visible_in_tree():
        var size: Vector2 = node.size
        var tr: Transform2D = node.get_global_transform_with_canvas()
        var points := PackedVector2Array([tr.origin,tr*Vector2(size.x,0),tr*size,tr*Vector2(0,size.y),tr.origin])
        marker.draw_polyline(points,shadow,4.0,true)
        marker.draw_polyline(points,accent,1.6,true)
        return
    if node is Node2D or node is Node3D:
        moves.draw(marker,node,eye,true)

func _process(dt: float) -> void:
    advance_catalog()
    if marker.visible or (preview and not selected.is_empty()):
        marker.visible = preview and not selected.is_empty()
        marker.queue_redraw()
    if preview and flying and is_instance_valid(eye) and not held.is_empty():
        var move := Vector3(float(held.has(KEY_D))-float(held.has(KEY_A)),float(held.has(KEY_E))-float(held.has(KEY_Q)),float(held.has(KEY_S))-float(held.has(KEY_W)))
        var speed := clampf(radius,0.75,50.0)*(3.0 if held.has(KEY_SHIFT) else 1.0)
        pivot += eye.global_basis * move.normalized() * minf(dt,0.05) * speed
        eye.global_position = pivot+eye.global_basis.z*radius
