# Exercise the Inspect position tool directly, without a host or game input.
extends SceneTree

const Tool = preload("res://__studio/position_tool.gd")
const Gizmo = preload("res://__studio/move_gizmo.gd")
const START := Vector2(115, 107) # Off-grid: snap the delta, not the destination.

var world: Node2D
var dot: Node2D
var selected: Node
var eye: Camera3D
var moves: Tool
var cursor := Vector2.ZERO
var modifier := KEY_NONE
var edges: Array[bool] = []
var failed := false

func _initialize() -> void:
    call_deferred("verify")

func verify() -> void:
    for dependency: Script in [Tool, Gizmo]:
        if not dependency.can_instantiate():
            quit(1)
            return
    root.size = Vector2i(640, 360)
    await process_frame
    for exercise in [clicks, axes, center, cancel_preview, canceled_release, numeric, renamed,
            replaced, spatial, transformed_2d, transformed_3d]:
        world = Node2D.new()
        world.name = "World"
        world.position = Vector2(13, 7)
        root.add_child(world)
        current_scene = world
        dot = Node2D.new()
        dot.name = "Dot"
        world.add_child(dot)
        dot.global_position = START
        selected = dot
        eye = null
        modifier = KEY_NONE
        moves = Tool.new()
        edges.clear()
        moves.dragging.connect(func(active: bool): edges.append(active))
        exercise.call()
        world.free()
    if failed:
        quit(1)
        return
    print("MOVE_OK")
    quit()

func check(ok: bool, message: String) -> void:
    if not ok:
        failed = true
        push_error(message)

func send(event: InputEventMouse) -> bool:
    event.position = cursor
    event.global_position = cursor
    event.ctrl_pressed = modifier == KEY_CTRL
    event.meta_pressed = modifier == KEY_META
    event.shift_pressed = modifier == KEY_SHIFT
    return moves.pointer(event, selected, eye)

func button(down: bool, canceled := false) -> bool:
    var event := InputEventMouseButton.new()
    event.button_index = MOUSE_BUTTON_LEFT
    event.button_mask = MOUSE_BUTTON_MASK_LEFT if down else 0
    event.pressed = down
    event.canceled = canceled
    return send(event)

func press(offset := Vector2.ZERO, key := KEY_NONE) -> void:
    cursor = Gizmo.handles(selected, eye).center + offset
    modifier = key
    check(button(true) and moves.active(), "Handle did not capture the press at %s" % cursor)

func motion(delta: Vector2) -> void:
    var event := InputEventMouseMotion.new()
    event.button_mask = MOUSE_BUTTON_MASK_LEFT
    event.relative = delta
    cursor += delta
    check(send(event) and moves.active(), "Captured motion escaped the tool")

func release() -> void:
    check(button(false) and not moves.active(), "Handle did not consume the release")

func clicks() -> void:
    cursor = Gizmo.handles(dot, null).center
    moves.enabled = false
    check(not button(true) and not moves.active(), "Disabled tool intercepted selection")
    moves.enabled = true
    cursor += Vector2(140, 100)
    check(not button(true) and not moves.active(), "Miss intercepted selection")
    press()
    motion(Vector2.RIGHT)
    release()
    check(dot.global_position == START and moves.edits.is_empty(), "Click jitter created a move")
    check(edges == [true, false], "Expected one pair of drag notifications")

func axes() -> void:
    press(Vector2.RIGHT * 32, KEY_CTRL)
    motion(Vector2(13, 9))
    check(dot.global_position == START + Vector2(16, 0), "X preview did not constrain and snap")
    release()
    dot.global_position.y += 11
    check(moves.history(world, false) == dot and dot.global_position == START + Vector2(0, 11), "Undo overwrote Y")
    dot.global_position.y += 3
    check(moves.history(world, true) == dot and dot.global_position == START + Vector2(16, 14), "Redo overwrote Y")
    var before := dot.global_position
    press(Vector2.DOWN * 32, KEY_META)
    motion(Vector2(17, -11))
    release()
    check(dot.global_position == before + Vector2(0, -8), "Y handle or Command snap failed")
    check(moves.history(world, false) == dot and dot.global_position == before, "Y undo failed")
    press()
    motion(Vector2(9, 6))
    release()
    check(moves.future.is_empty(), "Divergent drag retained redo")

func center() -> void:
    press()
    motion(Vector2(12, -9))
    check(dot.global_position == START + Vector2(12, -9), "Center preview missing")
    motion(Vector2(-5, 3))
    var end := START + Vector2(7, -6)
    check(dot.global_position == end and moves.edits.is_empty(), "Motion accumulated incorrectly or committed early")
    release()
    check(edges == [true, false] and moves.edits.size() == 1, "One drag must commit once")
    check(moves.history(world, false) == dot and dot.global_position == START, "Center undo failed")
    check(moves.edits.is_empty() and moves.future.size() == 1, "Undo did not transfer the whole gesture")
    check(moves.history(world, true) == dot and dot.global_position == end, "Center redo failed")
    dot.global_position.y += 1
    check(moves.history(world, false) == null and moves.status == "conflict", "Conflicting undo succeeded")
    check(dot.global_position == end + Vector2.DOWN, "Conflicting undo partially restored X")

func cancel_preview() -> void:
    press(Vector2.ZERO, KEY_SHIFT)
    motion(Vector2(40, 0))
    var fine := dot.global_position.x - START.x
    check(is_equal_approx(fine, 4.0), "Shift did not apply a tenth of the drag")
    check(moves.cancel() and not moves.active() and dot.global_position == START, "Cancel did not restore preview")
    check(edges == [true, false], "Cancel did not end the drag hint")
    press()
    motion(Vector2(12, -9))
    dot.global_position.y = 181
    check(moves.cancel() and dot.global_position == Vector2(START.x, 181), "Cancel must restore only unchanged fields")
    check(not moves.cancel() and moves.edits.is_empty() and moves.future.is_empty(), "Cancel created history or stayed active")

func canceled_release() -> void:
    press(Vector2.RIGHT * 32)
    motion(Vector2(12, 0))
    check(dot.global_position == START + Vector2(12, 0), "Missing preview before canceled release")
    check(button(false, true) and not moves.active(), "Canceled release was not consumed")
    check(dot.global_position == START, "Canceled release did not roll back the preview")
    check(moves.edits.is_empty() and moves.future.is_empty(), "Canceled release committed history")
    check(edges == [true, false], "Canceled release did not end the drag hint")

func numeric() -> void:
    moves.set_axis(dot, 0, 73, START.x - 1)
    check(moves.status == "conflict" and dot.global_position == START and moves.edits.is_empty(), "Stale numeric edit succeeded")
    moves.set_axis(dot, 0, 73, START.x)
    check(moves.status == "" and dot.global_position == Vector2(73, START.y), "Valid numeric edit failed")
    check(moves.history(world, false) == dot and dot.global_position == START, "Numeric undo failed")
    dot.global_position.x += 1
    check(moves.history(world, true) == null and moves.status == "conflict", "Stale redo succeeded")
    check(dot.global_position == START + Vector2.RIGHT, "Stale redo overwrote X")

func renamed() -> void:
    moves.set_axis(dot, 0, 73, START.x)
    press()
    motion(Vector2(12, -9))
    dot.name = "Elsewhere"
    check(moves.cancel() and dot.global_position == Vector2(85, START.y - 9), "Cancel wrote through a renamed path")
    dot.global_position.x = 73 # Match the edit's expected value; only the path is stale.
    check(moves.history(world, false) == null and moves.status == "gone", "Undo followed a renamed node")
    check(dot.global_position.x == 73, "Undo wrote through a renamed path")

func replaced() -> void:
    moves.set_axis(dot, 0, 73, START.x)
    press()
    motion(Vector2(12, -9))
    var preview := dot.global_position
    var old_name := dot.name
    dot.free()
    dot = Node2D.new()
    dot.name = old_name
    world.add_child(dot)
    dot.global_position = preview
    check(moves.cancel() and dot.global_position == preview, "Cancel wrote to a same-path replacement")
    dot.global_position.x = 73
    check(moves.history(world, false) == null and moves.status == "gone", "Undo accepted a replacement instance")
    check(dot.global_position.x == 73, "Undo wrote to a replacement instance")

func spatial() -> void:
    eye = Camera3D.new()
    eye.projection = Camera3D.PROJECTION_ORTHOGONAL
    eye.size = 6
    eye.position.z = 5
    world.add_child(eye)
    eye.make_current()
    var box := Node3D.new()
    world.add_child(box)
    var start := Vector3(0.125, 0.125, 0)
    box.global_position = start
    selected = box
    press(Vector2.ZERO, KEY_CTRL)
    motion(eye.unproject_position(start + Vector3(0.64, -0.91, 0)) - eye.unproject_position(start))
    release()
    check(box.global_position.is_equal_approx(start + Vector3(0.5, -1, 0)), "3D drag did not snap to half-unit deltas")
    check(moves.history(world, false) == box and box.global_position.is_equal_approx(start), "3D undo failed")

    # Derive each drag from the camera, independently of the gizmo's projection math.
    eye.projection = Camera3D.PROJECTION_PERSPECTIVE
    eye.position = Vector3(4, 4, 6)
    eye.look_at(start)
    for axis: Vector3 in [Vector3.RIGHT, Vector3.UP, Vector3.BACK]:
        var destination := start + 0.75 * axis
        var delta := eye.unproject_position(destination) - eye.unproject_position(start)
        press(delta.normalized() * 32)
        motion(delta)
        release()
        check(box.global_position.is_equal_approx(destination), "3D axis drag missed %s" % destination)
        check(moves.history(world, false) == box and box.global_position.is_equal_approx(start), "3D axis undo failed")

func transformed_2d() -> void:
    world.position = Vector2(100, 100)
    world.rotation_degrees = 30
    world.scale = Vector2(1.5, 1.05)
    dot.position = Vector2(50, 50)
    transformed_history()

func transformed_3d() -> void:
    var parent := Node3D.new()
    world.add_child(parent)
    parent.rotation_degrees = Vector3(25, 30, 15)
    parent.scale = Vector3(1.5, 1.05, 1.1)
    var box := Node3D.new()
    parent.add_child(box)
    box.position = Vector3(0.3, 0.6, 0.2)
    box.rotation_degrees = Vector3(0, 45, 5)
    selected = box
    eye = Camera3D.new()
    world.add_child(eye)
    eye.position = Vector3(3, 4, 10)
    eye.look_at(Vector3.ZERO)
    eye.make_current()
    transformed_history()

# Compare the entire local transform exactly, including the original basis.
# A world-space inverse round trip can otherwise drift by just one float step.
func check_local(initial: Variant, position: Variant, step: String) -> void:
    var expected: Variant = initial
    expected.origin = position
    check(selected.transform == expected, "%s %s changed local position or basis" % [selected.get_class(), step])

func transformed_history() -> void:
    var initial: Variant = selected.transform
    var positions := [selected.position]
    for i in 3:
        var x: float = selected.global_position.x
        var axis: Vector2 = Gizmo.handles(selected, eye).axes[0]
        press(axis.normalized() * 32)
        motion(Vector2(12, 0))
        check(selected.global_position.x > x, "Transformed X drag did not move the target")
        positions.append(selected.position)
        check_local(initial, positions[i + 1], "preview %d" % i)
        release()
        check_local(initial, positions[i + 1], "release %d" % i)
    check(moves.edits.size() == 3, "Expected three transformed X edits")
    for redo: bool in [false, true]:
        for i in 3:
            var step := ("redo" if redo else "undo") + " %d" % i
            var index := i + 1 if redo else 2 - i
            check(moves.history(world, redo) == selected, "%s %s failed: %s" % [selected.get_class(), step, moves.status])
            check_local(initial, positions[index], step)
    press()
    motion(Vector2(12, 5))
    check(selected.position != positions[3], "Missing transformed preview before Escape")
    check_local(initial, selected.position, "Escape preview")
    check(moves.cancel() and not moves.active(), "Escape did not cancel transformed drag")
    check_local(initial, positions[3], "Escape")
    check(moves.edits.size() == 3 and moves.future.is_empty(), "Escape changed transformed history")
