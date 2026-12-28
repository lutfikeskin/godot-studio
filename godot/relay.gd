extends Node3D

const LABELS := {"Portal":"Geçit", "Beacon":"Enerji kristali", "Courier":"Gezgin", "Pine":"Çam", "HUD/Objective":"Görev göstergesi"}
const Gizmo = preload("res://__studio/move_gizmo.gd")
const MOVABLE := ["Portal","Beacon","Courier","Pine"]
const YAW := 0.34
var focus := Vector3(0, 1.0, 0)
var yaw := YAW
var pitch := 0.46
var radius := 18.0
var mode := "inspect"
var chosen := "Portal"
# LABELS supplies localization only. The selectable structure comes from Godot.
var indexed := {}
var marker: Node2D
var moves := preload("res://__studio/position_tool.gd").new()
var clock := 0.0
var spin: MeshInstance3D
var barrier: MeshInstance3D
var signal_light: MeshInstance3D
var transport
var callback
var materials := {}
var samples := PackedFloat32Array()
var last_draw: int = 0
var window_start: int = 0
var bench_windows := 0
var bench := false
var manual := {}
var flying := false
var last_actor := Vector3.ZERO
var input_owned := true
@onready var camera: Camera3D = $Eye
@onready var gate = $Portal
@onready var actor: StaticBody3D = $Courier
@onready var beacon: StaticBody3D = $Beacon
@onready var hud: Label = $HUD/Objective

func mat(tint: String) -> StandardMaterial3D:
    if not materials.has(tint):
        var m := StandardMaterial3D.new()
        m.albedo_color = Color(tint.trim_prefix("!"))
        m.roughness = 0.84
        if tint.begins_with("!"):
            m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
        materials[tint] = m
    return materials[tint]

func shape(base: Node3D, mesh: PrimitiveMesh, at: Vector3, tint: String) -> MeshInstance3D:
    var obj := MeshInstance3D.new()
    mesh.material = mat(tint)
    obj.mesh = mesh
    obj.position = at
    obj.name = mesh.get_class().trim_suffix("Mesh")
    base.add_child(obj,true)
    return obj

func box(base: Node3D, at: Vector3, ext: Vector3, tint: String) -> MeshInstance3D:
    var mesh := BoxMesh.new()
    mesh.size = ext
    return shape(base, mesh, at, tint)

func column(base: Node3D, at: Vector3, lower: float, upper: float, h: float, tint: String, sides: int = 8) -> MeshInstance3D:
    var mesh := CylinderMesh.new()
    mesh.radial_segments = sides
    mesh.rings = 1
    mesh.top_radius = upper
    mesh.bottom_radius = lower
    mesh.height = h
    return shape(base,mesh,at,tint)

func hitbox(base: Node3D, at: Vector3, size: Vector3) -> void:
    var body := CollisionShape3D.new()
    var collision := BoxShape3D.new()
    collision.size = size
    body.shape = collision
    body.position = at
    body.name = "Hitbox"
    base.add_child(body,true)

func fir(base: Node3D, at: Vector3, size: float) -> void:
    column(base, at+Vector3.UP*0.7*size,0.17*size,0.12*size,1.45*size,"553a37",6)
    for i in 3:
        column(base, at+Vector3.UP*(1.28+0.64*i)*size, (1.0-i*0.18)*size,0,1.65*size,["154453","22625f","368778"][i],7)

func build_world() -> void:
    var env := Environment.new()
    env.background_mode = Environment.BG_SKY
    var sky := Sky.new()
    var air := ProceduralSkyMaterial.new()
    air.sky_top_color = Color("729acb")
    air.sky_horizon_color = Color("ffe0ad")
    air.ground_horizon_color = Color("ffddb4")
    air.ground_bottom_color = Color("8fb4cf")
    air.sun_angle_max = 0.0
    sky.sky_material = air
    env.sky = sky
    env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    env.ambient_light_color = Color("d2e3ff")
    env.ambient_light_energy = 0.31
    env.fog_enabled = true
    env.fog_light_color = Color("c2d1e1")
    env.fog_density = 0.003
    env.fog_sky_affect = 0.25
    camera.environment = env
    var sun := DirectionalLight3D.new()
    sun.rotation_degrees = Vector3(-52,-32,0)
    sun.light_color = Color("fff1cc")
    sun.light_energy = 0.91
    sun.shadow_enabled = true
    sun.directional_shadow_max_distance = 46
    sun.name = "Sun"
    add_child(sun)
    var world := Node3D.new()
    world.name = "Island"
    add_child(world)
    column(world,Vector3(0,-1.8,0),4.6,7.1,2.9,"40506b",12)
    column(world,Vector3(0,-0.47,0),7.22,7.14,0.68,"846248",12)
    column(world,Vector3(0,-0.14,0),7.17,7.15,0.28,"558c60",12)
    var rand := RandomNumberGenerator.new()
    rand.seed = 42
    for i in 27:
        var a := i*TAU/27
        var pos := Vector3(sin(a),0,cos(a))*rand.randf_range(31,57)
        var h := rand.randf_range(10,29)
        column(world,pos+Vector3(0,-14,0),rand.randf_range(8,18),0,h*1.8,["798bb3","758eaf","627ea1"][i%3],5)
    column(world,Vector3(0,-4.0,0),100,100,0.2,"327e9f",24)
    for i in 12:
        var a := i*TAU/12
        var p := Vector3(sin(a),0,cos(a))*rand.randf_range(13,25)
        var r := rand.randf_range(1.0,3.7)
        column(world,p+Vector3.DOWN*3.65,r*1.3,r,2.6,"65788a",7)
        column(world,p+Vector3.DOWN*2.3,r,r,0.25,"608f7c",7)
        fir(world,p+Vector3.DOWN*2.18,rand.randf_range(0.8,1.9))
    for i in 9:
        var z := -1.85 + float(i)*0.95
        box(world,Vector3(sin(z*0.62)*1.0,0.025,z),Vector3(1.7,0.10,0.82),"c6bda5").rotation.y = rand.randf_range(-0.17,0.17)
    for i in 28:
        var a := i*TAU/28
        var pos := Vector3(sin(a),0,cos(a))*rand.randf_range(5.7,6.7)
        if pos.z < -0.3 and absf(pos.x)>2.6 and i%2==0:
            fir(world,pos,rand.randf_range(0.7,1.55))
        else:
            var r := rand.randf_range(0.24,0.72)
            column(world,pos,r,r*0.48,r*1.4,"657788",5)
    for i in 72:
        var p := Vector3(rand.randf_range(-6,6),0.09,rand.randf_range(-6,6))
        if p.length()<6.65 and absf(p.x)>1.9:
            column(world,p,0.11,0.04,0.24,["ffd46b","f58967","9bcd75"][i%3],5)
    fir($Pine,Vector3.ZERO,1.2)
    hitbox($Pine,Vector3.UP*1.9,Vector3(1.65,3.8,1.65))

func build_actors() -> void:
    for side in [-1.0,1.0]:
        var x: float = side*1.48
        box(gate,Vector3(x,1.77,0),Vector3(0.52,3.54,0.65),"2b415a")
        box(gate,Vector3(x,0.38,0),Vector3(0.82,0.76,0.94),"59627a")
        box(gate,Vector3(x,3.35,0),Vector3(0.78,0.22,0.85),"d47d39")
        box(gate,Vector3(x,2.0,0.34),Vector3(0.09,1.48,0.06),"!8adcca")
        hitbox(gate,Vector3(x,1.75,0),Vector3(0.65,3.5,0.72))
    box(gate,Vector3.UP*3.76,Vector3(4.3,0.46,0.96),"294055")
    box(gate,Vector3.UP*4.09,Vector3(4.68,0.19,1.1),"b5663e")
    hitbox(gate,Vector3.UP*3.83,Vector3(4.65,0.66,1.1))
    barrier = box(gate,Vector3.UP*1.81,Vector3(2.52,3.58,0.27),"25445c")
    barrier.name = "Barrier"
    for i in 8:
        box(barrier,Vector3((i-3.5)*0.3,0,0.16),Vector3(0.24,3.42,0.05),"326575")
    signal_light = box(barrier,Vector3(0,0.15,0.34),Vector3(0.64,0.64,0.18),"!ffe193")
    signal_light.name = "Signal"
    signal_light.rotation.z = PI/4
    hitbox(gate,Vector3.UP*1.77,Vector3(2.45,3.52,0.4))
    column(beacon,Vector3.UP*0.28,0.78,0.52,0.56,"495570")
    column(beacon,Vector3.UP*0.6,0.52,0.52,0.13,"!ffb44c")
    spin = column(beacon,Vector3.UP*1.9,0.54,0,0.82,"!ffce53",5)
    spin.name = "Crystal"
    column(spin,Vector3.DOWN*0.84,0,0.54,0.87,"!f38944",5).name = "Tip"
    hitbox(beacon,Vector3.UP*1.2,Vector3(1.15,2.36,1.15))
    for side in [-1,1]:
        box(actor,Vector3(side*0.18,0.22,0),Vector3(0.25,0.42,0.33),"2b394e")
        box(actor,Vector3(side*0.45,0.64,0),Vector3(0.16,0.42,0.34),"e2e5da")
    box(actor,Vector3.UP*0.62,Vector3(0.64,0.56,0.48),"e15a39")
    box(actor,Vector3.UP*1.17,Vector3(0.9,0.63,0.68),"f7eacd")
    box(actor,Vector3(0,1.19,0.34),Vector3(0.74,0.34,0.13),"142f47")
    for side in [-1,1]:
        box(actor,Vector3(side*0.18,1.21,0.417),Vector3(0.086,0.15,0.04),"!60fbee")
    hitbox(actor,Vector3.UP*0.78,Vector3(1.0,1.55,0.8))
    var chip := StyleBoxFlat.new()
    chip.bg_color = Color("192937cf")
    chip.set_corner_radius_all(9)
    hud.add_theme_stylebox_override("normal",chip)

func _ready() -> void:
    build_world()
    build_actors()
    index_scene(self)
    moves.limit = 6.0
    moves.dragging.connect(drag_changed)
    marker = Node2D.new()
    marker.z_index = -1
    $HUD.add_child(marker)
    marker.draw.connect(draw_marker)
    place_camera()
    refresh()
    bench = not OS.has_feature("web") and "--studio-benchmark" in OS.get_cmdline_user_args()
    if OS.has_feature("web") or bench:
        RenderingServer.frame_post_draw.connect(sample_frame)
    if OS.has_feature("web"):
        transport = JavaScriptBridge.get_interface("StudioTransport")
        callback = JavaScriptBridge.create_callback(receive)
        transport.bind(callback)
        publish(true)

func drag_changed(active: bool) -> void:
    if active:
        manual.clear()
        flying = false
    if transport!=null:
        transport.send(JSON.stringify({"type":"drag","active":active}))

func receive(args: Array) -> void:
    if args.size()!=1 or not args[0] is String:
        return
    var msg = JSON.parse_string(args[0])
    if msg is Dictionary:
        command(msg)

func command(msg: Dictionary) -> void:
    var op = msg.get("op")
    if mode!="inspect" and op not in ["blur","resume","mode","reset"]:
        return
    if op in ["property","check_changes","revert"] and moves.active():
        moves.cancel()
        publish(false,false,"conflict")
        return
    if op in ["blur","mode","reset","move","select","set","undo","redo","focus","home"]:
        moves.cancel()
    var key := str(msg.get("id",""))
    var status := ""
    match op:
        "mode":
            if key not in ["inspect","play"]:
                return
            mode = key
            manual.clear()
            flying = false
        "cancel":
            manual.clear()
            flying = false
            if not moves.cancel():
                return
            status = moves.status
        "move":
            if key not in ["on","off"]:
                return
            moves.enabled = key=="on"
        "select":
            if not indexed.has(key):
                return
            chosen = key
            if msg.get("frame")==true:
                focus_selection()
        "home":
            focus = Vector3(0,1,0)
            yaw = YAW
            pitch = 0.46
            radius = 18
        "focus":
            focus_selection()
        "set":
            if not MOVABLE.has(key) or key!=chosen:
                return
            var axis := ["x","y","z"].find(msg.get("axis"))
            var value = msg.get("value")
            if axis<0 or typeof(value) not in [TYPE_FLOAT,TYPE_INT] or not is_finite(value):
                return
            var node: Node3D = indexed[key]
            var expected = msg.get("expected",node.global_position[axis])
            if typeof(expected) not in [TYPE_FLOAT,TYPE_INT] or not is_finite(expected):
                return
            moves.set_axis(node,axis,value,expected)
            status = moves.status
        "property":
            if key!=chosen or not (MOVABLE.has(key) or (msg.get("field")=="tint" and tint_target(key))):
                return
            moves.set_property_value(indexed[key],msg)
            status = moves.status
        "check_changes":
            if valid_serial(msg.get("request")):
                publish(false,false,"",int(msg.request))
            return
        "revert":
            if not valid_serial(msg.get("key")) or not valid_serial(msg.get("stamp")):
                return
            var restored := moves.revert(self,int(msg.key),int(msg.stamp))
            if restored:
                chosen = str(get_path_to(restored))
            status = moves.status
        "undo","redo":
            var target := moves.history(self,op=="redo")
            if target:
                chosen = str(get_path_to(target))
            status = moves.status
        "blur":
            manual.clear()
            flying = false
            input_owned = false
            return
        "resume":
            input_owned = true
            return
        "reset":
            # Reset Courier only. Its fixed child meshes start with no
            # surface overrides. Keep the other actors' edits undoable.
            for part in actor.get_children():
                if part is MeshInstance3D and part.get_surface_override_material(0):
                    part.set_surface_override_material(0,null)
            moves.inspect_values(null)
            moves.forget_changes(actor)
            for stack in [moves.edits,moves.future]:
                for i in range(stack.size()-1,-1,-1):
                    var owner := instance_from_id(stack[i].id) as Node
                    if not owner or owner==actor or actor.is_ancestor_of(owner):
                        stack.remove_at(i)
            actor.position = Vector3(1.35,0,3)
            actor.rotation = Vector3.ZERO
            actor.scale = Vector3.ONE
            actor.show()
            gate.opened = false
            gate.powered = false
            barrier.position.y = 1.81
            spin.show()
        _:
            return
    if mode=="inspect":
        place_camera()
    refresh()
    publish(false,false,status)

func place_camera(offset: Vector3 = Vector3.ZERO) -> void:
    camera.rotation = Vector3(-pitch,yaw,0)
    focus += camera.basis*offset
    camera.position = focus + camera.basis.z*radius

func focus_selection() -> void:
    var target: Node = indexed.get(chosen)
    if not target is Node3D or target==camera:
        return
    focus = target.global_position
    radius = 8.0
    if MOVABLE.has(chosen):
        var bounds: Variant = Gizmo.bounds(target,camera)
        if bounds is AABB:
            var box: AABB = bounds.expand(focus)
            focus = box.get_center()
            var projection := camera.get_camera_projection()
            var span := maxf(absf(projection.x.x),absf(projection.y.y))
            var reach := box.size.length()*0.5
            radius = clampf(reach*1.35*sqrt(1.0+span*span),3.0,camera.far*0.75)

func refresh() -> void:
    hud.text = "GEÇİT AÇIK" if gate.opened else ("1/1   ·   E   Aç" if gate.powered else "0/1   ·   Kristal")
    hud.modulate = Color("ffe09d") if chosen=="HUD/Objective" and mode=="inspect" else Color.WHITE
    marker.visible = mode=="inspect"

func draw_marker() -> void:
    if mode!="inspect":
        return
    var target: Node = indexed.get(chosen)
    if target==hud:
        marker.draw_rect(hud.get_global_rect().grow(1),Color("ffe09d"),false,2.0,true)
    elif target is Node3D and target!=camera and target.is_visible_in_tree() and camera.is_current():
        moves.draw(marker,target,camera,MOVABLE.has(chosen))

func index_scene(node: Node) -> void:
    indexed[str(get_path_to(node))] = node
    for child in node.get_children():
        index_scene(child)

func state_of(key: String) -> Dictionary:
    var n: Node = indexed[key]
    var item := {"id":key,"name":LABELS.get(key,str(n.name)),"path":str(n.get_path()),"type":n.get_class(),"source":scene_file_path,"script":n.get_script().resource_path if n.get_script() else ""}
    item["parent"] = str(n.get_parent().get_path()) if n != self else ""
    item["readOnly"] = not MOVABLE.has(key)
    item["controller"] = get_script().resource_path
    if n is Control:
        var rect: Rect2 = n.get_global_rect()
        item["rect"] = [rect.position.x,rect.position.y,rect.size.x,rect.size.y]
    if n is Node3D:
        var v: Vector3 = n.global_position
        item["position"] = [snappedf(v.x,0.01),snappedf(v.y,0.01),snappedf(v.z,0.01)]
        if MOVABLE.has(key):
            # Keep short demo coordinates only when they round-trip to the same real_t.
            for axis in 3:
                if Vector2(item.position[axis],0).x!=v[axis]:
                    item.position[axis] = v[axis]
            var screen := camera.unproject_position(v+Vector3.UP)
            item["screen"] = [screen.x,screen.y]
    return item

# Decorative parts remain position-locked. Only their own tint is
# adjustable, not other instances of a shared demo material.
func tint_target(key: String) -> bool:
    return MOVABLE.has(key.get_slice("/",0)) and indexed.get(key) is MeshInstance3D

static func valid_serial(value: Variant) -> bool:
    return typeof(value) in [TYPE_FLOAT,TYPE_INT] and value>0 and value<=9007199254740991 and floor(value)==value

func publish(with_structure: bool = false, picked: bool = false, status: String = "", checked: int = 0) -> void:
    if transport==null or moves.active():
        return
    # The demo has a fixed tree. Send it once, then refresh gameplay actors
    # and the selected node only, not hundreds of static meshes per tick.
    var items := []
    for key in LABELS:
        items.push_back(state_of(key))
    if not LABELS.has(chosen):
        items.push_back(state_of(chosen))
    var payload := {"type":"scene","mode":mode,"selected":chosen,"items":items,"powered":gate.powered,"opened":gate.opened,"frame":Engine.get_process_frames()}
    payload["undo"] = not moves.edits.is_empty()
    payload["redo"] = not moves.future.is_empty()
    payload["move"] = moves.enabled
    var allow := MOVABLE.has(chosen)
    var values := moves.inspect_values(indexed[chosen] if mode=="inspect" and (allow or tint_target(chosen)) else null)
    if not allow:
        values.erase("pose")
        values.erase("visibility")
    if not values.is_empty():
        payload["inspector"] = values
    if mode=="inspect":
        var changes := moves.changes(self)
        if changes.overflow or not changes.rows.is_empty():
            payload["changes"] = changes
        if checked>0:
            payload["changeRequest"] = checked
    if status:
        payload["status"] = status
    elif picked:
        payload["status"] = "hit"
    if with_structure:
        var nodes := []
        for key in indexed:
            nodes.push_back(state_of(key))
        payload["structure"] = nodes
    transport.send(JSON.stringify(payload))

func handle_key(event: InputEventKey) -> void:
    var key: int = event.physical_keycode if event.physical_keycode!=0 else event.keycode
    if not event.pressed:
        manual.erase(key)
        return
    if mode=="play":
        manual[key] = true
        if key==KEY_E and actor.position.distance_to(gate.position)<2.55:
            gate.activate()
            refresh()
            publish()
        return
    var physical := key
    key = event.keycode if event.keycode else physical
    if key==KEY_ESCAPE:
        command({"op":"cancel"})
    elif moves.active() or event.alt_pressed:
        return
    elif event.ctrl_pressed or event.meta_pressed:
        if key==KEY_Z or key==KEY_Y:
            command({"op":"redo" if event.shift_pressed or key==KEY_Y else "undo"})
    elif flying:
        manual[physical] = true
    elif key==KEY_F:
        command({"op":"focus"})
    elif key==KEY_W and not moves.enabled:
        command({"op":"move","id":"on"})

func _input(event: InputEvent) -> void:
    if not input_owned:
        return
    if event is InputEventKey and not event.echo:
        handle_key(event)
        return
    if mode!="inspect" or not event is InputEventMouse:
        return
    if event.is_canceled():
        command({"op":"cancel"})
        return
    if event is InputEventMouseMotion and flying and not (event.button_mask & MOUSE_BUTTON_MASK_RIGHT):
        flying = false
        manual.clear()
    var dragging := moves.active()
    var target: Node3D = null
    # The HUD owns new presses, but a drag crossing it still needs the release.
    if MOVABLE.has(chosen):
        var node: Node3D = indexed[chosen]
        if dragging or (camera.is_current() and node.is_visible_in_tree() and not hud.get_global_rect().has_point(event.position)):
            target = node
    if moves.pointer(event,target,camera) or dragging:
        get_viewport().set_input_as_handled()
        if dragging and not moves.active():
            var released: bool = event is InputEventMouseButton and event.button_index==MOUSE_BUTTON_LEFT and not event.pressed
            publish(false,released,moves.status)
        return
    if event is InputEventMouseMotion:
        var middle := bool(event.button_mask & MOUSE_BUTTON_MASK_MIDDLE)
        var right := flying and bool(event.button_mask & MOUSE_BUTTON_MASK_RIGHT)
        if middle and event.shift_pressed:
            focus += (-camera.global_transform.basis.x*event.relative.x + camera.global_transform.basis.y*event.relative.y)*radius*0.0016
        elif middle or right:
            var eye := camera.position
            yaw -= event.relative.x*0.006
            pitch = clampf(pitch+event.relative.y*0.006,0.07,1.44)
            if right:
                focus = eye - Basis.from_euler(Vector3(-pitch,yaw,0)).z*radius
    if event is InputEventMouseButton and event.button_index==MOUSE_BUTTON_RIGHT:
        flying = event.pressed
        manual.clear()
    elif event is InputEventMouseButton and event.pressed:
        if event.button_index==MOUSE_BUTTON_WHEEL_UP:
            radius = maxf(radius*0.91,3.0)
        elif event.button_index==MOUSE_BUTTON_WHEEL_DOWN:
            radius = minf(radius*1.09,camera.far*0.75)
        elif event.button_index==MOUSE_BUTTON_LEFT:
            pick(event.position)

func pick(point: Vector2) -> void:
    if hud.get_global_rect().has_point(point):
        chosen = "HUD/Objective"
    else:
        var origin := camera.project_ray_origin(point)
        var query := PhysicsRayQueryParameters3D.create(origin,origin+camera.project_ray_normal(point)*camera.far)
        var hit := get_world_3d().direct_space_state.intersect_ray(query)
        if hit.is_empty() or not hit.collider.is_visible_in_tree():
            return
        chosen = str(get_path_to(hit.collider))
    refresh()
    publish(false,true)

func _process(delta: float) -> void:
    # Inspect must keep the crystal's child transform space stable for
    # guarded edits (including the tip's private surface override).
    if mode=="play":
        clock += delta
        spin.rotation.y += delta
        spin.position.y = 1.94 + 0.1*sin(clock*2.5)
    if marker.visible:
        marker.queue_redraw()
    var v := Vector3(float(manual.has(KEY_D))-float(manual.has(KEY_A)),0,float(manual.has(KEY_S))-float(manual.has(KEY_W))).normalized()
    var dt := minf(delta,0.05)
    if mode=="inspect":
        if not moves.active():
            var fly := Vector3(v.x,float(manual.has(KEY_E))-float(manual.has(KEY_Q)),v.z)
            place_camera(fly.normalized()*dt*(18.0 if manual.has(KEY_SHIFT) else 6.0))
    else:
        if not v.is_zero_approx():
            var dest := actor.position+v*dt*4.2
            if Vector2(dest.x,dest.z).length()<6.25:
                actor.position = dest
            actor.rotation.y = atan2(v.x,v.z)
        camera.position = Vector3(0,10.8,14)
        camera.look_at(Vector3.ZERO)
        if not gate.powered and actor.position.distance_to(beacon.position)<1.32:
            gate.powered = true
            spin.hide()
            refresh()
            publish()
        if actor.position!=last_actor and (v.is_zero_approx() or Engine.get_process_frames()%8==0):
            last_actor = actor.position
            publish()
    if gate.opened:
        barrier.position.y = move_toward(barrier.position.y,-1.95,dt*4.5)

# Wall-clock intervals between CPU-side frame_post_draw callbacks; not simulated
# delta, GPU completion, monitor scan-out, or input-to-photon latency.
func sample_frame() -> void:
    var now := Time.get_ticks_usec()
    if last_draw == 0:
        window_start = now
        last_draw = now
        return
    samples.append((now-last_draw)/1000.0)
    last_draw = now
    var elapsed := now-window_start
    if elapsed < 1000000:
        return
    samples.sort()
    var report := {"type":"metrics","frames":samples.size(),"elapsed":elapsed,"fps":roundi(samples.size()*1000000.0/elapsed),"p95":snappedf(samples[ceili(samples.size()*0.95)-1],0.1)}
    if transport!=null:
        transport.send(JSON.stringify(report))
    if bench:
        var size := get_viewport().get_visible_rect().size
        report["size"] = [size.x,size.y]
        report["gpu"] = RenderingServer.get_video_adapter_name()
        print("STUDIO_FRAME ",JSON.stringify(report))
        bench_windows += 1
        if bench_windows >= 11:
            get_tree().quit()
    samples.clear()
    window_start = now
