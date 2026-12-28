# Net visual changes are local to Inspect. Exercise the real edit history and
# Lens command path with in-memory nodes; only the Web transport is replaced.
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

func edit(tool: Tool, node: Node, field: String, value: Variant, index := 0) -> void:
    var group := "pose" if field in ["rotation", "scale"] else ("visibility" if field == "visible" else "tint")
    var stamp: int = tool.inspect_values(node)[group].stamp
    tool.set_property_value(node, {"op":"property", "stamp":stamp, "field":field, "index":index, "value":value})
    check(tool.status == "", "Refused fixture edit: " + field)

func row(changes: Dictionary, node: Node, field: String, stale := false) -> Dictionary:
    var id := str(node.get_instance_id())
    var matches: Array = changes.rows.filter(func(r): return r.id == id and r.field == field)
    check(matches.size() == 1, "Expected one %s row for %s" % [field, node.get_path()])
    var result: Dictionary = matches.front()
    check(result.path == str(node.get_path()) and result.stale == stale, "Wrong path or staleness: " + field)
    for value in [result.key, result.stamp]:
        check(value is int and value > 0 and value <= 9007199254740991, "Unsafe change identifier")
    # Keep the exact receipt a host would have seen, even after later edits.
    return result.duplicate(true)

func refuse(tool: Tool, scene: Node, receipt: Dictionary) -> void:
    var size := tool.edits.size()
    var future := tool.future.size()
    check(tool.revert(scene, receipt.key, receipt.stamp) == null and tool.status in ["conflict", "gone"]
        and tool.edits.size() == size and tool.future.size() == future, "Stale revert accepted or history changed")

func numbers(actual: Array, expected: Array) -> void:
    check(actual.size() == expected.size(), "Wrong vector length")
    for i in mini(actual.size(), expected.size()):
        check(is_equal_approx(actual[i], expected[i]), "Expected %s, got %s" % [expected, actual])

func gestures() -> void:
    var world := Node2D.new()
    var item := Node2D.new()
    var tool := Tool.new()
    root.add_child(world)
    world.add_child(item)
    item.position = Vector2(180, 120)
    tool.set_axis(item, 0, 180, 180)
    edit(tool, item, "visible", true)
    check(tool.edits.is_empty() and tool.changes(world).rows.is_empty(), "No-op created a row")
    for cancel in [true, false]:
        var press := InputEventMouseButton.new()
        press.position = item.position
        press.button_index = MOUSE_BUTTON_LEFT
        press.button_mask = MOUSE_BUTTON_MASK_LEFT
        press.pressed = true
        tool.pointer(press, item, null)
        var motion := InputEventMouseMotion.new()
        motion.button_mask = MOUSE_BUTTON_MASK_LEFT
        motion.position = press.position + Vector2(12, 8)
        tool.pointer(motion, item, null)
        check(tool.active() and item.position == Vector2(192, 128) and tool.changes(world).rows.is_empty(),
            "Preview was missing or committed early")
        if cancel:
            check(tool.cancel() and item.position == Vector2(180, 120) and tool.changes(world).rows.is_empty(),
                "Canceled drag left a change")
        else:
            press.pressed = false
            press.button_mask = 0
            press.position = motion.position
            tool.pointer(press, item, null)
    var drag := row(tool.changes(world), item, "position")
    numbers(drag.before, [180, 120])
    numbers(drag.after, [192, 128])
    tool.set_axis(item, 0, 180, 192)
    var net := row(tool.changes(world), item, "position")
    numbers(net.after, [180, 128])
    check(net.before == drag.before and net.stamp != drag.stamp, "Move lost its baseline or reused a stamp")
    refuse(tool, world, drag)
    check(item.position == Vector2(180, 128), "Old drag overwrote later coordinates")
    tool.set_axis(item, 1, 120, 128)
    check(tool.changes(world).rows.is_empty(), "Returning to the initial position retained a row")
    check(tool.history(world, false) == item and row(tool.changes(world), item, "position").after == net.after,
        "Undo did not recover the net move")
    check(tool.history(world, true) == item and tool.changes(world).rows.is_empty(), "Redo left a ghost move")
    world.free()

func mixed_history(world: Node, item: Node) -> void:
    var tool := Tool.new()
    var flat := item is Node2D
    root.add_child(world)
    world.add_child(item)
    world.position = Vector2(40, 24) if flat else Vector3(40, 24, -10)
    world.scale = Vector2(2, 4) if flat else Vector3(2, 4, 2)
    item.position = Vector2(4, 3) if flat else Vector3(4, 3, 2)
    world.hide() # Effective visibility is false even before the local edit.
    var states := [item.transform]
    edit(tool, item, "rotation", 30, 0 if flat else 1)
    states.append(item.transform)
    tool.set_axis(item, 0, 58, 48)
    states.append(item.transform)
    edit(tool, item, "scale", 1.5, 1 if flat else 2)
    states.append(item.transform)
    edit(tool, item, "visible", false)
    states.append(item.transform)
    var changes := tool.changes(world)
    check(changes.rows.size() == 3 and not changes.overflow, "Expected position, combined pose and visibility")
    var move := row(changes, item, "position")
    numbers(move.before, [48, 36] if flat else [48, 36, -6])
    numbers(move.after, [58, 36] if flat else [58, 36, -6])
    var pose := row(changes, item, "pose")
    numbers(pose.before.rotation, [0] if flat else [0, 0, 0])
    numbers(pose.before.scale, [1, 1] if flat else [1, 1, 1])
    numbers(pose.after.rotation, [30] if flat else [0, 30, 0])
    numbers(pose.after.scale, [1, 1.5] if flat else [1, 1, 1.5])
    var visibility := row(changes, item, "visible")
    check(visibility.before == true and visibility.after == false, "Visibility was not local")

    # Revert a non-top group. Its rotation and scale must replay as one edit.
    var reverted: Variant = states[0]
    reverted.origin = states[2].origin
    states.append(reverted)
    check(tool.revert(world, pose.key, pose.stamp) == item and item.transform == reverted and not item.visible
        and tool.edits.size() == 5, "Pose revert changed the pivot, visibility or history length")
    changes = tool.changes(world)
    check(changes.rows.size() == 2 and row(changes, item, "position") == move
        and row(changes, item, "visible") == visibility, "Revert invalidated independent rows")
    var counts := [0, 1, 2, 2, 3, 2]
    for redo in [false, true]:
        for i in 5:
            var step := i + 1 if redo else 4 - i
            check(tool.history(world, redo) == item and item.transform == states[step] and item.visible == (step < 4),
                "Wrong mixed history state at step %d" % step)
            changes = tool.changes(world)
            check(changes.rows.size() == counts[step], "Wrong net row count at step %d" % step)
            if step == 4:
                var restored := row(changes, item, "pose")
                check(restored.after == pose.after and restored.stamp != pose.stamp, "Reused a retired pose stamp")
            if step == 2:
                numbers(row(changes, item, "pose").after.scale, pose.before.scale)
    move = row(changes, item, "position")
    visibility = row(changes, item, "visible")
    check(tool.revert(world, move.key, move.stamp) == item and item.transform == states[0] and not item.visible,
        "World move revert failed to restore the exact local transform")
    check(tool.revert(world, visibility.key, visibility.stamp) == item and item.visible and not item.is_visible_in_tree()
        and tool.changes(world).rows.is_empty(), "Visibility revert followed the hidden parent")
    world.free()

func tints() -> void:
    var world := Node.new()
    var tool := Tool.new()
    root.add_child(world)
    var drawing := Sprite2D.new()
    world.add_child(drawing)
    var authored := Color(0.23, 0.46, 0.71, 0.6123)
    drawing.self_modulate = authored
    edit(tool, drawing, "tint", "#FE42Ab")
    var tint := row(tool.changes(world), drawing, "self")
    check(tint.before == "#" + authored.to_html(false) and tint.after == "#fe42ab", "Wrong self tint RGB")
    check(tool.revert(world, tint.key, tint.stamp) == drawing and drawing.self_modulate == authored,
        "Revert quantized an authored color or lost alpha")

    var source := StandardMaterial3D.new()
    source.albedo_color = authored
    var mesh := BoxMesh.new()
    mesh.material = source
    var model := MeshInstance3D.new()
    var peer := MeshInstance3D.new()
    for node in [model, peer]:
        node.mesh = mesh
        world.add_child(node)
    edit(tool, model, "tint", "#abcdef")
    edit(tool, model, "tint", "#21Cd43")
    var surface := row(tool.changes(world), model, "surface")
    var copy := model.get_surface_override_material(0) as StandardMaterial3D
    check(surface.before == "#" + authored.to_html(false) and surface.after == "#21cd43"
        and copy and copy != source and copy.albedo_color == Color(Color("21cd43"), authored.a), "Wrong net surface tint")
    check(peer.get_active_material(0) == source and source.albedo_color == authored, "Tint escaped to the shared peer")
    check(tool.revert(world, surface.key, surface.stamp) == model and not model.get_surface_override_material(0)
        and model.get_active_material(0) == source and tool.changes(world).rows.is_empty(), "Did not restore missing override")
    check(tool.history(world, false) == model and model.get_active_material(0) == copy, "Lost private override on Undo")
    surface = row(tool.changes(world), model, "surface")
    source.roughness = 0.25 # The hidden base changed, but displayed RGB did not.
    refuse(tool, world, surface)
    check(model.get_active_material(0) == copy and peer.get_active_material(0) == source and mesh.material == source
        and source.albedo_color == authored and source.roughness == 0.25, "Revealed or mutated a shared peer material")
    world.free()

func guards() -> void:
    for fault in ["renamed", "reparented", "replaced", "changed"]:
        var world := Node2D.new()
        var holder := Node2D.new()
        var item := Node2D.new()
        var tool := Tool.new()
        root.add_child(world)
        holder.name = "Holder"
        world.add_child(holder)
        item.name = "Target"
        holder.add_child(item)
        tool.set_axis(item, 0, 17, 0)
        var move := row(tool.changes(world), item, "position")
        match fault:
            "renamed":
                item.name = "Other"
            "reparented":
                # Same absolute path and instance, different parent identity.
                holder.name = "Old"
                var other := Node2D.new()
                other.name = "Holder"
                world.add_child(other)
                item.reparent(other)
            "replaced":
                item.free()
                item = Node2D.new()
                item.name = "Target"
                holder.add_child(item)
                item.position.x = 17
            "changed":
                item.position.x = 99
        var before := item.position
        refuse(tool, world, move) # No refresh between the external change and the request.
        check(item.position == before, "Revert wrote through a %s target" % fault)
        var changes := tool.changes(world)
        check(changes.rows.all(func(r): return r.stale), "Fresh row for a %s target" % fault)
        if fault == "changed":
            var stale := row(changes, item, "position", true)
            check(stale.stamp != move.stamp and row(tool.changes(world), item, "position", true) == stale,
                "Staleness did not issue one stable new stamp")
            refuse(tool, world, stale)
            check(item.position == before, "Reverted an explicitly stale row")
        world.free()

func retirement() -> void:
    var world := Node2D.new()
    var branch := Node2D.new()
    var child := Node2D.new()
    var peer := Node2D.new()
    var tool := Tool.new()
    root.add_child(world)
    world.add_child(branch)
    branch.add_child(child)
    world.add_child(peer)
    edit(tool, branch, "visible", false)
    tool.set_axis(child, 0, 7, 0)
    tool.set_axis(peer, 0, 8, 0)
    var retired := row(tool.changes(world), child, "position")
    var kept := row(tool.changes(world), peer, "position")
    tool.forget_changes(branch)
    var changes := tool.changes(world)
    check(changes.rows.size() == 1 and row(changes, peer, "position") == kept, "Subtree reset affected a sibling")
    refuse(tool, world, retired)
    check(child.position.x == 7 and not branch.visible, "Forgetting a subtree wrote to the scene")
    world.free()

func capacity() -> void:
    var world := Node2D.new()
    var tool := Tool.new()
    root.add_child(world)
    # Repeated edits exceed the rolling Undo limit, not the net row limit.
    tool.set_axis(world, 0, 1, 0)
    var first := row(tool.changes(world), world, "position")
    for i in range(1, 31):
        tool.set_axis(world, 0, i + 1, i)
    var changes := tool.changes(world)
    var net := row(changes, world, "position")
    check(not changes.overflow and net.before == first.before and net.after[0] == 31, "Undo limit lost the first baseline")
    tool.reset()
    for i in 31:
        var node := Node2D.new()
        world.add_child(node)
        tool.set_axis(node, 0, 32 + i, 31)
        if i == 29:
            changes = tool.changes(world)
            check(changes.rows.size() == 30 and not changes.overflow, "Premature overflow")
    changes = tool.changes(world)
    check(changes.rows.size() == 30 and changes.overflow, "Missing bound or overflow notice")
    var keys := {}
    var ids := {}
    for entry in changes.rows:
        check(not keys.has(entry.key) and not ids.has(entry.id), "Duplicate change at capacity")
        keys[entry.key] = true
        ids[entry.id] = true
    tool.reset()
    changes = tool.changes(world)
    check(changes.rows.is_empty() and not changes.overflow, "Reset retained changes or overflow")
    tool.set_axis(world, 0, 32, 31)
    var next := row(tool.changes(world), world, "position")
    numbers(next.before, [31, 0])
    check(next.stamp != first.stamp, "Reset reused a stamp")
    world.free()

func send(lens: Lens, msg: Dictionary) -> void:
    lens.receive([JSON.stringify(msg)])

func move_x(lens: Lens, item: Node, expected: int, value: int) -> void:
    lens.selected = str(item.get_instance_id())
    lens.publish()
    lens.command("set", expected, value, lens.run)
    check(lens.last.status == "" and item.global_position.x == value, "Failed X edit on " + str(item.get_path()))

func revert_move(lens: Lens, move: Dictionary) -> void:
    send(lens, {"op":"revert", "run":lens.run, "rev":lens.outline.revision, "key":move.key, "stamp":move.stamp})
    check(lens.last.status == "", "Guard refused a restored move on " + move.path)

func rounded_position(parent: Node, child: Node) -> void:
    var tool := Tool.new()
    root.add_child(parent)
    parent.add_child(child)
    parent.position.x = 1000000
    parent.scale.x = 0.01
    tool.set_axis(child, 0, 999999, 1000000)
    tool.set_axis(parent, 0, 0, 1000000)
    edit(tool, parent, "scale", 100)
    tool.set_axis(child, 0, 300, child.global_position.x)
    check(child.position.x == 3, "Expected a real local offset before restoring the parent")
    for group in ["pose", "position"]:
        var change := row(tool.changes(parent), parent, group)
        check(tool.revert(parent, change.key, change.stamp) == parent, "Failed parent " + group + " revert")
    var snapshot := tool.changes(parent)
    check(child.position.x == 3 and child.global_position.x == 1000000, "Fixture did not round in world space")
    check(snapshot.rows.size() == 1, "Lost a real child move to world rounding: " + child.get_class())
    if snapshot.rows.size() == 1:
        var stale := row(snapshot, child, "position", true)
        check(stale.before == stale.after, "World projection unexpectedly distinguishable")
        refuse(tool, parent, stale)
    parent.free()

func position_chain(parent: Node, child: Node, scenario: String) -> void:
    root.add_child(parent)
    current_scene = parent
    parent.add_child(child)
    var lens := Lens.new()
    root.add_child(lens)
    lens.begin_scene(parent, "test")
    move_x(lens, child, 0, 10)
    if scenario == "external":
        child.position.x = 30 # Same world X as the parent move, but not owned by Inspect.
    else:
        move_x(lens, parent, 0, 20)
    var destination := 20 if scenario == "same local" else 40
    move_x(lens, child, 30, 0 if scenario == "revert parent" else destination)

    if scenario == "revert parent":
        # World X matched the baseline, but local X never did.
        revert_move(lens, row(lens.last.changes, parent, "position"))
        check(parent.position.x == 0 and child.position.x == -20 and child.global_position.x == -20,
            "Parent revert rewrote the child's local move")
        var rows: Array = lens.last.get("changes", {}).get("rows", [])
        check(rows.size() == 1 and rows[0].id == str(child.get_instance_id()) and rows[0].field == "position"
            and (rows[0].stale or (rows[0].before[0] == 0 and rows[0].after[0] == -20)),
            "Parent revert dropped or misreported the child move: " + child.get_class())
    elif scenario == "external":
        lens.command("undo", 0, 0, lens.run)
        var stale := row(lens.last.changes, child, "position", true)
        refuse(lens.moves, parent, stale)
        check(child.position.x == 30 and lens.last.redo, "Undo or Revert claimed an external child move")
    else:
        if scenario == "redo":
            for step in [["undo", 30], ["undo", 10], ["redo", 30], ["redo", 40]]:
                lens.command(step[0], 0, 0, lens.run)
                check(lens.last.status == "" and child.global_position.x == step[1],
                    "Wrong child world X after %s, expected %d" % step)
        lens.command("undo", 0, 0, lens.run)
        lens.command("undo", 0, 0, lens.run)
        var move := row(lens.last.changes, child, "position")
        check(parent.position.x == 0 and child.position.x == 10 and move.before[0] == 0 and move.after[0] == 10,
            "Undo did not recover the first child move")
        if scenario == "branch":
            lens.command("undo", 0, 0, lens.run)
            check(child.position.x == 0 and not lens.last.has("changes"), "Undo left a child diff at baseline")
            var retired: int = move.stamp
            move_x(lens, child, 0, 7)
            move = row(lens.last.changes, child, "position")
            check(not lens.last.redo and move.stamp != retired and move.before[0] == 0 and move.after[0] == 7,
                "Wrong child diff on new branch")
        # A quote requires the exact fresh receipt to survive a new engine check.
        send(lens, {"op":"check_changes", "run":lens.run, "rev":lens.outline.revision, "request":1})
        check(lens.last.changeRequest == 1 and lens.last.changes.rows == [move] and not move.stale,
            "Child move cannot be quoted after " + scenario)
        revert_move(lens, move)
        check(child.position.x == 0 and not lens.last.has("changes"), "Child revert failed after " + scenario)
    lens.free()
    paused = false
    parent.free()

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
    check(not lens.last.has("changes"), "Empty Inspect state had changes")
    lens.selected = str(item.get_instance_id())
    lens.publish()
    lens.command("set", 0, 18, lens.run)
    var move := row(lens.last.changes, item, "position")
    send(lens, {"op":"quote", "run":lens.run, "rev":lens.outline.revision,
        "id":lens.selected, "path":str(item.get_path()), "request":1})
    check(lens.last.outline.kind == "quote" and not lens.last.has("changes")
        and lens.last.items.all(func(n): return not n.has("changes")), "Changes leaked into a quote")
    lens.selected = str(peer.get_instance_id())
    lens.publish()
    check(row(lens.last.changes, item, "position") == move, "Selection changed a move receipt")
    var msg := {"op":"revert", "run":lens.run, "rev":lens.outline.revision, "key":move.key, "stamp":move.stamp}
    for bad in [{"run":"old"}, {"rev":msg.rev - 1}, {"key":move.key + 1}, {"stamp":move.stamp + 1},
            {"key":move.key + 0.5}, {"stamp":move.stamp + 0.5}]:
        send(lens, msg.merged(bad, true))
        check(item.position.x == 18 and lens.moves.edits.size() == 1, "Accepted malformed or stale revert: " + str(bad))
    send(lens, {"op":"mode", "run":lens.run, "id":"play"})
    check(lens.last.mode == "play" and not lens.last.has("changes")
        and lens.last.items.all(func(n): return not n.has("changes")), "Changes leaked into Play")
    msg.rev = lens.outline.revision
    send(lens, msg)
    check(item.position.x == 18 and lens.moves.edits.size() == 1, "Revert ran in Play")
    send(lens, {"op":"mode", "run":lens.run, "id":"inspect"})
    check(row(lens.last.changes, item, "position") == move, "Play lost an untouched move")
    msg.rev = lens.outline.revision
    send(lens, msg)
    check(item.position.x == 0 and peer.position.x == 0 and not lens.last.has("changes")
        and lens.moves.edits.size() == 2, "Revert followed selection or did not commit exactly once")
    lens.command("undo", 0, 0, lens.run)
    check(item.position.x == 18 and row(lens.last.changes, item, "position").stamp != move.stamp,
        "Undo did not republish a fresh move")
    send(lens, msg)
    check(item.position.x == 18 and lens.last.redo, "Replayed old revert after Undo")
    var restored := row(lens.last.changes, item, "position")
    send(lens, {"op":"mode", "run":lens.run, "id":"play"})
    item.position.x = 30
    send(lens, {"op":"mode", "run":lens.run, "id":"inspect"})
    var stale := row(lens.last.changes, item, "position", true)
    check(stale.stamp != restored.stamp and stale.after == restored.after, "Play became a fresh Inspect edit")
    var replacement := Node2D.new()
    root.add_child(replacement)
    current_scene = replacement
    lens.begin_scene(replacement, "test")
    check(not lens.last.has("changes"), "A new scene inherited changes")
    lens.selected = str(replacement.get_instance_id())
    lens.publish()
    lens.command("set", 0, 18, lens.run)
    check(row(lens.last.changes, replacement, "position").stamp != move.stamp, "Scene change recycled a stamp")
    lens.free()
    paused = false
    replacement.free()
    world.free()

func verify() -> void:
    for dependency: Script in [Tool, Lens]:
        if not dependency.can_instantiate():
            quit(1)
            return
    root.size = Vector2i(640, 360)
    await process_frame
    gestures()
    mixed_history(Node2D.new(), Node2D.new())
    mixed_history(Node3D.new(), Node3D.new())
    tints()
    guards()
    retirement()
    capacity()
    rounded_position(Node2D.new(), Node2D.new())
    rounded_position(Node3D.new(), Node3D.new())
    for scenario in ["revert parent", "same local", "redo", "branch", "external"]:
        position_chain(Node2D.new(), Node2D.new(), scenario)
        position_chain(Node3D.new(), Node3D.new(), scenario)
    commands()
    if not failed:
        print("CHANGES_OK")
    quit(1 if failed else 0)
