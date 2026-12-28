extends Node3D

const LABELS := {"Portal":"Geçit", "Beacon":"Enerji kristali", "Courier":"Gezgin", "Pine":"Çam", "HUD/Objective":"Görev göstergesi"}
const RADII := {"Portal":2.1, "Beacon":0.88, "Courier":0.7, "Pine":1.1}
const YAW := 0.34
var focus := Vector3(0, 1.0, 0)
var yaw := YAW
var pitch := 0.46
var radius := 18.0
var mode := "inspect"
var chosen := "Portal"
# LABELS supplies localization only. The selectable structure comes from Godot.
var indexed := {}
var pin: Node2D
var clock := 0.0
var spin: MeshInstance3D
var halo: MeshInstance3D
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
    var ring := TorusMesh.new()
    ring.inner_radius = 0.95
    ring.outer_radius = 1.0
    halo = shape(self,ring,Vector3.ZERO,"!fff0bb")
    halo.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
    var chip := StyleBoxFlat.new()
    chip.bg_color = Color("192937cf")
    chip.set_corner_radius_all(9)
    hud.add_theme_stylebox_override("normal",chip)

func _ready() -> void:
    build_world()
    build_actors()
    index_scene(self)
    pin = Node2D.new()
    $HUD.add_child(pin)
    pin.draw.connect(draw_pin)
    camera.rotation = Vector3(-pitch,yaw,0)
    camera.position = focus + camera.basis.z*radius
    refresh()
    bench = not OS.has_feature("web") and "--studio-benchmark" in OS.get_cmdline_user_args()
    if OS.has_feature("web") or bench:
        RenderingServer.frame_post_draw.connect(sample_frame)
    if OS.has_feature("web"):
        transport = JavaScriptBridge.get_interface("StudioTransport")
        callback = JavaScriptBridge.create_callback(receive)
        transport.bind(callback)
        publish(true)

func receive(args: Array) -> void:
    if args.size()!=1 or not args[0] is String:
        return
    var msg = JSON.parse_string(args[0])
    if not msg is Dictionary:
        return
    var key := str(msg.get("id",""))
    match msg.get("op"):
        "mode":
            if key not in ["inspect","play"]:
                return
            mode = key
            manual.clear()
        "select":
            if not indexed.has(key) or mode!="inspect":
                return
            chosen = key
        "home":
            focus = Vector3(0,1,0)
            yaw = YAW
            pitch = 0.46
            radius = 18
        "focus":
            if RADII.has(chosen) and mode=="inspect":
                focus = get_node(chosen).position + Vector3.UP*1.15
                radius = 10
            elif mode=="inspect" and indexed.get(chosen) is Node3D and indexed[chosen]!=camera:
                focus = indexed[chosen].global_position
                radius = 8
        "set":
            if not RADII.has(key) or key!=chosen or mode!="inspect":
                return
            var axis := str(msg.get("axis",""))
            if axis not in ["x","y","z"] or typeof(msg.get("value"))!=TYPE_FLOAT:
                return
            var node := get_node(key) as Node3D
            var pos := node.position
            pos[axis] = clampf(msg.value,-6,6)
            node.position = pos
        "blur":
            manual.clear()
            input_owned = false
            return
        "resume":
            input_owned = true
            return
        "reset":
            actor.position = Vector3(1.35,0,3)
            actor.rotation = Vector3.ZERO
            gate.opened = false
            gate.powered = false
            barrier.position.y = 1.81
            spin.show()
        _:
            return
    refresh()
    publish()

func refresh() -> void:
    hud.text = "GEÇİT AÇIK" if gate.opened else ("1/1   ·   E   Aç" if gate.powered else "0/1   ·   Kristal")
    hud.modulate = Color("ffe09d") if chosen=="HUD/Objective" and mode=="inspect" else Color.WHITE
    pin.visible = mode=="inspect" and not RADII.has(chosen)
    halo.visible = mode=="inspect" and RADII.has(chosen)
    if halo.visible:
        halo.position = get_node(chosen).position + Vector3.UP*0.107
        halo.scale = Vector3.ONE*RADII[chosen]

func draw_pin() -> void:
    var target: Node = indexed.get(chosen)
    if mode!="inspect" or not target is Node3D or target==camera or RADII.has(chosen) or not target.is_visible_in_tree():
        return
    if camera.is_position_behind(target.global_position):
        return
    var point := camera.unproject_position(target.global_position)
    pin.draw_circle(point,10.0,Color("163443"),false,4.0,true)
    pin.draw_circle(point,10.0,Color("fff0bb"),false,2.0,true)
    pin.draw_circle(point,2.0,Color("fff0bb"))

func index_scene(node: Node) -> void:
    if node == halo:
        return
    indexed[str(get_path_to(node))] = node
    for child in node.get_children():
        index_scene(child)

func state_of(key: String) -> Dictionary:
    var n: Node = indexed[key]
    var item := {"id":key,"name":LABELS.get(key,str(n.name)),"path":str(n.get_path()),"type":n.get_class(),"source":scene_file_path,"script":n.get_script().resource_path if n.get_script() else ""}
    item["parent"] = str(n.get_parent().get_path()) if n != self else ""
    item["readOnly"] = not RADII.has(key)
    item["controller"] = get_script().resource_path
    if n is Control:
        var rect: Rect2 = n.get_global_rect()
        item["rect"] = [rect.position.x,rect.position.y,rect.size.x,rect.size.y]
    if n is Node3D:
        var v: Vector3 = n.global_position
        item["position"] = [snappedf(v.x,0.01),snappedf(v.y,0.01),snappedf(v.z,0.01)]
        if RADII.has(key):
            var screen := camera.unproject_position(v+Vector3.UP)
            item["screen"] = [screen.x,screen.y]
    return item

func publish(with_structure: bool = false, picked: bool = false) -> void:
    if transport==null:
        return
    # The demo has a fixed tree. Send it once, then refresh gameplay actors
    # and the selected node only, not hundreds of static meshes per tick.
    var items := []
    for key in LABELS:
        items.push_back(state_of(key))
    if not LABELS.has(chosen):
        items.push_back(state_of(chosen))
    var payload := {"type":"scene","mode":mode,"selected":chosen,"items":items,"powered":gate.powered,"opened":gate.opened,"frame":Engine.get_process_frames()}
    if picked:
        payload["status"] = "hit"
    if with_structure:
        var nodes := []
        for key in indexed:
            nodes.push_back(state_of(key))
        payload["structure"] = nodes
    transport.send(JSON.stringify(payload))

func _input(event: InputEvent) -> void:
    if not input_owned:
        return
    if event is InputEventKey and not event.echo:
        var key: int = event.physical_keycode if event.physical_keycode!=0 else event.keycode
        if event.pressed:
            manual[key] = true
        else:
            manual.erase(key)
        if mode=="play" and event.pressed and key==KEY_E and actor.position.distance_to(gate.position)<2.55:
            gate.activate()
            refresh()
            publish()
    if mode!="inspect":
        return
    if event is InputEventMouseMotion:
        if event.button_mask & MOUSE_BUTTON_MASK_MIDDLE and event.shift_pressed:
            focus += (-camera.global_transform.basis.x*event.relative.x + camera.global_transform.basis.y*event.relative.y)*radius*0.0016
        elif event.button_mask & (MOUSE_BUTTON_MASK_MIDDLE | MOUSE_BUTTON_MASK_RIGHT):
            var eye := camera.position
            yaw -= event.relative.x*0.006
            pitch = clampf(pitch+event.relative.y*0.006,0.07,1.44)
            if event.button_mask & MOUSE_BUTTON_MASK_RIGHT:
                focus = eye - Basis.from_euler(Vector3(-pitch,yaw,0)).z*radius
    if event is InputEventMouseButton and event.pressed:
        if event.button_index==MOUSE_BUTTON_WHEEL_UP:
            radius = maxf(radius*0.91,3.0)
        elif event.button_index==MOUSE_BUTTON_WHEEL_DOWN:
            radius = minf(radius*1.09,40.0)
        elif event.button_index==MOUSE_BUTTON_LEFT:
            pick(event.position)

func pick(point: Vector2) -> void:
    if hud.get_global_rect().has_point(point):
        chosen = "HUD/Objective"
    else:
        var origin := camera.project_ray_origin(point)
        var query := PhysicsRayQueryParameters3D.create(origin,origin+camera.project_ray_normal(point)*90)
        var hit := get_world_3d().direct_space_state.intersect_ray(query)
        if hit.is_empty():
            return
        chosen = str(get_path_to(hit.collider))
    refresh()
    publish(false,true)

func _process(delta: float) -> void:
    clock += delta
    if pin.visible:
        pin.queue_redraw()
    spin.rotation.y += delta
    spin.position.y = 1.94 + 0.1*sin(clock*2.5)
    var v := Vector3(float(manual.has(KEY_D))-float(manual.has(KEY_A)),0,float(manual.has(KEY_S))-float(manual.has(KEY_W))).normalized()
    var dt := minf(delta,0.05)
    if mode=="inspect":
        camera.rotation = Vector3(-pitch,yaw,0)
        focus += camera.basis*v*dt*6
        camera.position = focus + camera.basis.z*radius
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
