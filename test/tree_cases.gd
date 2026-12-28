# Exercise the real Lens and its wire format on disposable, in-memory scenes.
extends SceneTree

class Lens extends "res://mock.gd":
    func emit(packet: Dictionary) -> void:
        super.emit(packet)
        print("STUDIO_PROBE ",JSON.stringify(packet))

    func send(op: String, id: String="", from_run: String="") -> void:
        receive([JSON.stringify({"op":op,"run":from_run if from_run else run,"rev":outline.revision,
            "id":id,"path":available.get(id),"request":outline.sequence+1})])

var lens := Lens.new()

func _initialize() -> void:
    call_deferred("verify")

func verify() -> void:
    root.size = Vector2i(640,360)
    root.notification(Node.NOTIFICATION_WM_MOUSE_ENTER)
    var world := Node.new()
    world.name = "World"
    root.add_child(world)
    current_scene = world
    root.add_child(lens)
    match OS.get_cmdline_user_args()[0]:
        "spin": await spin_box(world)
        "nested": nested(world)
        "script": swap_script(world)
        "reset": await reset(world)
    quit()

func reset(world: Node) -> void:
    lens.begin_scene(world,"test")
    var first := lens.run
    lens.send("mode","play")
    change_scene_to_file("res://map.tscn")
    # The old run is still on screen, but Godot has detached the scene.
    assert(current_scene == null)
    lens.send("mode","inspect")
    await scene_changed
    lens.begin_scene(current_scene,"test")
    assert(not paused)
    lens.send("mode","inspect")
    assert(paused)

    var harbor := str(current_scene.get_instance_id())
    current_scene.get_node("Dock/TideSwitch").connect("tide_changed",Callable(current_scene,"set_visible"))
    lens.send("select",harbor)
    lens.send("quote",harbor)
    lens.command("set",0,50,lens.run)
    lens.send("mode","play")
    lens.send("mode","inspect")
    lens.send("undo")
    lens.command("set",0,60,lens.run)
    lens.send("mode","play")

    var previous := lens.run
    reload_current_scene()
    lens.send("mode","inspect",first)
    await scene_changed
    lens.begin_scene(current_scene,"test")
    assert(not paused)
    # The refreshed run has just been published, not yet rendered by the host.
    lens.send("mode","inspect",first)
    lens.send("mode","inspect",previous.replace("test:","wrong:"))
    lens.send("mode","play",previous)
    lens.send("sync","",previous)
    lens.send("mode","inspect",previous)
    assert(not paused)
    lens.send("mode","inspect")
    assert(paused)
    var fresh := str(current_scene.get_instance_id())
    lens.send("mode","play",previous)
    lens.send("select",fresh,previous)
    lens.send("select",fresh)
    lens.command("set",0,99,previous)
    lens.send("mode","play")
    lens.send("mode","inspect",previous)
    assert(not paused)

    # Even a just-published run cannot consume old commands.
    previous = lens.run
    reload_current_scene()
    await scene_changed
    lens.begin_scene(current_scene,"test")
    lens.send("mode","inspect",previous)
    assert(not paused)

func spin_box(world: Node) -> void:
    var spin := SpinBox.new()
    spin.name = "Count"
    spin.position = Vector2(72,90)
    spin.size = Vector2(208,54)
    world.add_child(spin)
    # A public child alongside the built-in editor must keep ordinal 0.
    var child := Node.new()
    child.name = "Public"
    spin.add_child(child)
    await process_frame
    lens.begin_scene(world,"test")
    for pos in [Vector2(105,117),Vector2(274,103),Vector2(274,130)]:
        var motion := InputEventMouseMotion.new()
        motion.position = pos
        motion.global_position = pos
        root.push_input(motion,true)
        await process_frame
        if pos.x==105:
            assert(root.gui_get_hovered_control()==spin.get_line_edit())
        var press := InputEventMouseButton.new()
        press.pressed = true
        press.button_index = MOUSE_BUTTON_LEFT
        press.position = pos
        lens._input(press)
        await physics_frame
        lens._physics_process(0)
    lens.send("select",str(child.get_instance_id()))

func nested(world: Node) -> void:
    var console := load("res://console.tscn") as PackedScene
    var outer := console.instantiate()
    var inner := console.instantiate()
    var other := console.instantiate()
    outer.name = "Outer"
    inner.name = "Inner"
    other.name = "Other"
    world.add_child(outer)
    outer.add_child(inner)
    world.add_child(other)
    lens.begin_scene(world,"test")
    for target in [outer,inner]:
        lens.send("select",str(target.get_instance_id()))
        lens.send("quote",str(target.get_instance_id()))

func swap_script(world: Node) -> void:
    for i in 79:
        var n := Area2D.new()
        n.name = "Leaf"+str(i)
        world.add_child(n)
    var target := world.get_child(78)
    var offscreen := Area2D.new()
    offscreen.name = "Offscreen"
    world.get_child(0).add_child(offscreen)
    lens.begin_scene(world,"test")
    lens.send("index")
    while not lens.outline.indexed:
        lens.advance_catalog()
    lens.send("select",str(target.get_instance_id()))
    lens.send("mode","play")
    target.set_script(load("res://switch.gd"))
    offscreen.set_script(load("res://switch.gd"))
    lens.send("mode","inspect")
    # No search traffic until the UI requests it again.
    lens.advance_catalog()
    lens.send("index")
    while not lens.outline.indexed:
        lens.advance_catalog()
    # The detail-only polling route must also remove the indexed script.
    target.set_script(null)
    lens.poll_at = 0
    lens._physics_process(0)
