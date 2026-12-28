# Local Inspector edits share a guarded history with world-space moves.
# Use real nodes and the real Lens command path, without a browser or assets.
extends SceneTree

const Tool = preload("res://__studio/position_tool.gd")
const Lens = preload("res://headless_lens.gd")
var failed := false

func _initialize() -> void:
    call_deferred("verify")

func check(ok: bool, detail: String) -> void:
    if not ok:
        failed = true
        push_error(detail)

func edit(stamp: Variant, field: String, index: Variant, value: Variant) -> Dictionary:
    return {"op":"property", "stamp":stamp, "field":field, "index":index, "value":value}

func mixed_history(world: Node, item: Node) -> void:
    root.add_child(world)
    world.add_child(item)
    if item is Node2D:
        world.rotation_degrees = 34
        world.scale = Vector2(1.5, 2.5)
        item.position = Vector2(17, 11)
        item.rotation_degrees = 23
        item.scale = Vector2(2, 0.75)
    else:
        world.rotation_degrees = Vector3(14, -12, 16)
        world.scale = Vector3(0.5, 1.5, 2)
        item.position = Vector3(11, 22, 7)
        item.rotation_degrees = Vector3(13, 23, 58)
        item.scale = Vector3(2, 0.5, 0.75)
    var tool := Tool.new()
    var axis := 0 if item is Node2D else 1
    var states := [item.transform]
    var pose: Dictionary = tool.inspect_values(item).pose
    check(is_equal_approx(pose.rotation[axis], 23) and is_equal_approx(pose.scale[axis+1], 0.75), "Expected local pose")
    var expected_scale: Variant = item.scale
    tool.set_property_value(item, edit(pose.stamp, "rotation", axis, -41))
    var angle: float = item.rotation_degrees if item is Node2D else item.rotation_degrees.y
    check(is_equal_approx(angle, -41) and item.scale.is_equal_approx(expected_scale)
        and item.position == states[0].origin, "Wrong local rotation, scale or pivot")
    states.append(item.transform)
    var x: float = item.global_position.x
    tool.set_axis(item, 0, x+5, x)
    check(is_equal_approx(item.global_position.x, x+5), "Missing position edit")
    states.append(item.transform)
    pose = tool.inspect_values(item).pose
    tool.set_property_value(item, edit(pose.stamp, "scale", axis+1, 1.25))
    expected_scale[axis+1] = 1.25
    check(item.scale.is_equal_approx(expected_scale) and item.position == states[2].origin
        and is_equal_approx(tool.inspect_values(item).pose.rotation[axis], -41), "Wrong local scale, angle or pivot")
    states.append(item.transform)
    world.hide()
    var visibility: Dictionary = tool.inspect_values(item).visibility
    check(visibility.visible and not visibility.effective, "Hidden ancestor masked local visibility")
    tool.set_property_value(item, edit(visibility.stamp, "visible", 0, false))
    check(not item.visible and tool.edits.size() == 4, "Expected one shared edit per command")

    # Compare exact stored matrices, not Euler angles reconstructed on replay.
    for redo in [false, true, false, true]:
        for i in 4:
            var step := i+1 if redo else 3-i
            check(tool.history(world, redo) == item, "Mixed history refused: " + tool.status)
            tool.inspect_values(item)
            check(item.transform == states[mini(step, 3)] and item.visible == (step != 4),
                "%s drift or wrong history order at step %d" % [item.get_class(), step])
    tool.history(world, false) # Visibility
    item.position *= 2
    for redo in [false, true]:
        var expected: Variant = states[3 if redo else 2]
        expected.origin = states[2].origin * 2
        check(tool.history(world, redo) == item and item.transform == expected, "Scale history overwrote independent position")
    item.rotation_degrees = world.rotation_degrees
    var changed: Variant = item.transform
    check(tool.history(world, false) == null and tool.status == "conflict" and item.transform == changed,
        "Scale undo overwrote another rotation")
    world.free()

# Regression: writing Node2D.position used to recompose a local basis
# at some (but not all) angles, silently invalidating the previous receipt.
func exact_move() -> void:
    var world := Node2D.new()
    var node := Node2D.new()
    var tool := Tool.new()
    root.add_child(world)
    world.add_child(node)
    node.position = Vector2(180,120)
    var initial := node.transform
    for angle in [3,-18,32,89]:
        tool.reset()
        var stamp: int = tool.inspect_values(node).pose.stamp
        tool.set_property_value(node,edit(stamp,"rotation",0,angle))
        var rotated := node.transform
        var turn: int = tool.inspect_values(node).pose.stamp
        var press := InputEventMouseButton.new()
        press.position = node.position
        press.button_index = MOUSE_BUTTON_LEFT
        press.button_mask = MOUSE_BUTTON_MASK_LEFT
        press.pressed = true
        tool.pointer(press,node,null)
        var motion := InputEventMouseMotion.new()
        motion.position = press.position+Vector2(54,9)
        motion.button_mask = MOUSE_BUTTON_MASK_LEFT
        tool.pointer(motion,node,null)
        check(tool.active() and node.position!=rotated.origin,"no drag preview on a rotated node")
        tool.cancel()
        check(node.transform==rotated and tool.edits.size()==1,"drag cancellation changed the basis")
        tool.set_axis(node,0,35,node.position.x)
        check(tool.inspect_values(node).pose.stamp==turn,"position write invalidated a pose")
        check(tool.history(world,false)==node and node.transform==rotated,"translation undo changed the basis")
        check(tool.history(world,false)==node and node.transform==initial,"pose undo no longer available")
    world.free()

func scale_boundaries(parent: Node, item: Node) -> void:
    root.add_child(parent)
    parent.add_child(item)
    var tool := Tool.new()
    for limit in [0.01,100.0]:
        tool.reset()
        tool.set_property_value(item,edit(tool.inspect_values(item).pose.stamp,"scale",0,limit))
        if item is Node3D:
            tool.set_property_value(item,edit(tool.inspect_values(item).pose.stamp,"rotation",1,3))
        for i in 12:
            var stamp: int = tool.inspect_values(item).pose.stamp
            tool.set_property_value(item,edit(stamp,"rotation",0,1+i%2))
            check(not tool.status and tool.inspect_values(item).has("pose"),"unrecorded boundary edit")
        while not tool.edits.is_empty():
            check(tool.history(parent,false)==item,"boundary undo failed")
    tool.reset()
    parent.position.y=5000
    parent.scale.y=0.01
    tool.set_axis(item,0,15,0)
    item.position.y=0.02
    var independent: Variant = item.position
    check(tool.history(parent,false)==null and tool.status=="conflict" and item.position==independent,
        "independent local edit lost through global rounding")
    parent.free()

func guards() -> void:
    var tool := Tool.new()
    var world := Node.new()
    root.add_child(world)
    for node in [Control.new(), AnimatableBody2D.new(), AnimatableBody3D.new()]:
        world.add_child(node)
        check(not tool.inspect_values(node).has("pose"), "Offered pose on " + node.get_class())
    var item := Node2D.new()
    world.add_child(item)
    var values := tool.inspect_values(item)
    var stamp: int = values.pose.stamp
    var vis: int = values.visibility.stamp
    check(stamp > 0 and vis > 0 and stamp != vis and tool.inspect_values(item).pose.stamp == stamp,
        "Invalid or unstable group stamp")
    for msg in [edit(0, "scale", 0, 2), edit(stamp+0.5, "scale", 0, 2), edit(9007199254740992, "scale", 0, 2),
            edit(vis, "scale", 0, 2), edit(stamp, "position", 0, 2), edit(stamp, "scale", 0.5, 2),
            edit(stamp, "scale", 2, 2), edit(stamp, "rotation", 1, 30), edit(stamp, "rotation", 0, -361),
            edit(stamp, "rotation", 0, 361), edit(stamp, "rotation", 0, NAN), edit(stamp, "scale", 0, INF),
            edit(stamp, "scale", 0, 0.005), edit(stamp, "scale", 0, 101), edit(stamp, "scale", 0, "2"),
            edit(vis, "visible", 1, false), edit(vis, "visible", 0, 0)]:
        tool.set_property_value(item, msg)
        check(tool.status == "conflict" and item.transform == Transform2D.IDENTITY
            and item.visible and tool.edits.is_empty(), "Accepted " + str(msg))
    item.scale.x = 2
    var changed := item.transform
    tool.set_property_value(item, edit(stamp, "rotation", 0, 30))
    check(tool.status == "conflict" and item.transform == changed, "Edit accepted an unseen basis change")
    item.skew = 0.25
    check(not tool.inspect_values(item).has("pose"), "Offered skewed 2D pose")
    item.skew = 0
    item.scale.y = -1
    check(not tool.inspect_values(item).has("pose"), "Offered mirrored 2D pose")
    var box := Node3D.new()
    world.add_child(box)
    box.scale = Vector3.ONE * 0.01
    tool.set_property_value(box,edit(tool.inspect_values(box).pose.stamp,"rotation",0,0.04))
    check(is_equal_approx(box.rotation_degrees.x,0.04),"small angle lost at small scale")
    box.basis = Basis.IDENTITY
    tool.set_property_value(box,edit(tool.inspect_values(box).pose.stamp,"scale",0,1.000009))
    check(box.scale.x==Vector3(1.000009,0,0).x,"representable scale edit was swallowed")
    box.basis = Basis(Vector3.RIGHT, Vector3(0.5, 1, 0), Vector3.BACK)
    check(not tool.inspect_values(box).has("pose"), "Offered sheared 3D pose")
    box.basis = Basis.from_scale(Vector3(-1, 1, 1))
    check(not tool.inspect_values(box).has("pose"), "Offered mirrored 3D pose")
    world.free()

func send(lens: Lens, msg: Dictionary) -> void:
    lens.receive([JSON.stringify(msg)])

func check_private(packet: Dictionary) -> void:
    check(not packet.has("inspector"), "Inspector leaked outside Inspect state")
    for item in packet.items:
        for key in ["inspector", "pose", "rotation", "scale", "visibility", "tint"]:
            check(not item.has(key), "Inspector data in scene item: " + key)

func commands() -> void:
    var world := Node2D.new()
    var item := Node2D.new()
    var peer := Node2D.new()
    root.add_child(world)
    current_scene = world
    world.add_child(item)
    world.add_child(peer)
    var lens := Lens.new()
    root.add_child(lens)
    lens.begin_scene(world, "test")
    lens.selected = str(item.get_instance_id())
    lens.publish()
    var msg := edit(lens.last.inspector.pose.stamp, "rotation", 0, 25)
    msg.merge({"id":lens.selected, "run":lens.run, "rev":lens.outline.revision, "path":str(item.get_path())})
    for stale in [{"run":"old"}, {"rev":msg.rev-1}, {"path":str(peer.get_path())}]:
        send(lens, msg.merged(stale, true))
        check(item.rotation == 0 and lens.moves.edits.is_empty(), "Accepted stale command: " + str(stale))
    lens.selected = str(peer.get_instance_id())
    lens.publish()
    send(lens, msg)
    msg.id = lens.selected
    msg.path = str(peer.get_path())
    send(lens, msg)
    check(item.rotation == 0 and peer.rotation == 0 and lens.moves.edits.is_empty(),
        "Edit followed selection or reused another node's stamp")
    msg.stamp = lens.last.inspector.pose.stamp
    send(lens, msg)
    var pose: Dictionary = lens.last.inspector.pose
    check(lens.last.undo and is_equal_approx(peer.rotation_degrees, 25)
        and is_equal_approx(pose.rotation[0], 25) and pose.stamp != msg.stamp, "Missing approved pose")
    msg.value = 50
    send(lens, msg)
    check(lens.last.status == "conflict" and is_equal_approx(peer.rotation_degrees, 25), "Replayed stale pose stamp")
    msg.stamp = lens.last.inspector.pose.stamp
    lens.capture_quote(peer, 1)
    check(lens.last.outline.kind == "quote", "Missing quote fixture")
    check_private(lens.last)
    send(lens, {"op":"mode", "run":lens.run, "id":"play"})
    check(lens.last.mode == "play", "Missing Play snapshot")
    check_private(lens.last)
    send(lens, msg)
    check(is_equal_approx(peer.rotation_degrees, 25), "Property edit ran in Play")
    lens.command("undo", 0, 0)
    check(is_equal_approx(peer.rotation_degrees, 25), "Undo ran in Play")
    lens.free()
    world.free()

func verify() -> void:
    root.size = Vector2i(640,360)
    await process_frame
    mixed_history(Node2D.new(), Node2D.new())
    mixed_history(Node3D.new(), Node3D.new())
    exact_move()
    scale_boundaries(Node2D.new(),Node2D.new())
    scale_boundaries(Node3D.new(),Node3D.new())
    guards()
    commands()
    if not failed:
        print("PROPERTIES_OK")
    quit(1 if failed else 0)
