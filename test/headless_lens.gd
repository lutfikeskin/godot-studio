# Test real command resolution, editing and snapshots. Replace only the Web port.
extends "res://__studio/lens.gd"
var last: Dictionary

func _ready() -> void:
    set_physics_process(false)
    set_process(false)
    get_tree().tree_changed.connect(queue_tree)
    get_tree().node_renamed.connect(outline.renamed)
    get_tree().node_added.connect(outline.renamed)
    get_tree().node_removed.connect(outline.renamed)

func emit(packet: Dictionary) -> void:
    last = packet

func command(op: String, expected: float, value: float, request_run: String="test:1") -> void:
    receive([JSON.stringify({"run":request_run,"op":op,"id":selected,"path":available.get(selected),"rev":outline.revision,"axis":"x","value":value,"expected":expected})])

func check(scene: Node, target: Node) -> Dictionary:
    current = scene
    run = "test:1"
    selected = str(target.get_instance_id())
    var added := Node2D.new()
    added.name = "Procedural"
    current.add_child(added)
    publish()
    var out := {"runtime":describe_current(added).runtimeOnly}
    out["small"]=last.items.size()==1 and last.outline.rows.size()<=64
    capture_quote(target,2)
    out["exact"]=last.request==2 and last.items.front().id==selected and last.outline.kind=="quote"
    var original = target.global_position
    command("set",original.x,55.0,"old:1")
    out["old_run"] = target.global_position==original
    command("set",original.x-1,48.0)
    out["stale_edit"] = target.global_position==original
    target.global_position = original
    edits.clear()
    command("set",original.x,11.0)
    target.global_position.y = 53.0
    command("undo",0,0)
    out["cross_axis"] = target.global_position.x==original.x and target.global_position.y==53.0
    target.global_position = original
    command("set",original.x,11.0)
    target.global_position.x = 75.0
    command("undo",0,0)
    out["conflict"] = target.global_position.x==75.0 and last.status=="conflict"
    point = Vector2(12,12)
    command("select",0,0)
    out["order"] = not point.is_finite()
    command("set",75.0,8.0)
    edits.clear()
    var host := Node2D.new()
    host.name = "Holder"
    added.add_child(host)
    var probe := Node2D.new()
    probe.name = "Watch"
    added.add_child(probe)
    selected = str(probe.get_instance_id())
    publish()
    out["branch"] = not last.outline.reset and last.outline.prune==[str(added.get_path())]
    var old_rev := outline.revision
    var old_path := str(probe.get_path())
    added.name = "Changed"
    publish()
    out["rename"] = old_rev<outline.revision and last.items[0].path!=old_path and last.items[0].path==str(probe.get_path())
    receive([JSON.stringify({"op":"set","run":run,"rev":old_rev,"id":selected,"path":str(probe.get_path()),"axis":"x","value":9,"expected":0})])
    out["stale_revision"] = last.status=="stale" and probe.position.x==0
    receive([JSON.stringify({"op":"set","run":run,"rev":outline.revision,"id":selected,"path":old_path,"axis":"x","value":9,"expected":0})])
    out["stale_path"] = last.status=="gone" and probe.position.x==0
    added.move_child(probe,0)
    publish()
    out["reorder"] = last.outline.rev>old_rev and last.outline.rows.any(func(row):return row[0]==selected and row[5]==0)
    probe.reparent(host)
    publish()
    out["reparent"] = last.items[0].parent==str(host.get_path()) and last.items[0].id==selected
    probe.position.x = 123
    poll_at = 0
    _physics_process(0)
    out["poll"] = last.items[0].position[0]==123 and last.outline.rows.size()==0
    command("set",123.0,90.0)
    var lost := selected
    probe.free()
    var replace := Node2D.new()
    replace.name = "Watch"
    host.add_child(replace)
    publish()
    out["replace"] = selected=="" and last.status=="gone" and resolve_target(lost)==null
    command("undo",0.0,0.0)
    out["undo_id"] = replace.position.x==0 and last.status=="gone"
    for i in 200:
        var row := Node.new()
        row.name = "Part"+str(i)
        host.add_child(row)
    selected = str(host.get_instance_id())
    publish()
    var seq := outline.sequence
    receive([JSON.stringify({"op":"page","run":run,"rev":outline.revision,"id":selected,"path":str(host.get_path()),"offset":144})])
    out["page"] = last.outline.seq==seq+1 and last.outline.rows.size()==49 and last.outline.rows[1][5]==144
    capture_quote(host,42)
    out["bounded_quote"] = last.childCount==201 and last.items.size()==15 and last.request==42
    var console := load("res://console.tscn") as PackedScene
    var first := console.instantiate()
    var second := console.instantiate()
    first.name = "HiddenPeer"
    second.name = "Near"
    host.add_child(first)
    host.add_child(second)
    var shell := second.get_node("Shell")
    selected = str(shell.get_instance_id())
    publish()
    capture_quote(shell,43)
    out["partial"] = last.truncated
    while outline.total==-1:
        advance_catalog()
    capture_quote(shell,44)
    out["offscreen_peer"] = not last.truncated and last.items.any(func(n):return n.path==str(first.get_node("Shell").get_path()))
    selected = ""
    var saved_tick := Engine.physics_ticks_per_second
    Engine.physics_ticks_per_second = 60
    inspect()
    var quick := Engine.physics_ticks_per_second==120 and get_tree().paused
    restore()
    out["clock"] = quick and Engine.physics_ticks_per_second==60
    Engine.physics_ticks_per_second = 90
    inspect()
    out["custom_clock"] = Engine.physics_ticks_per_second==90
    restore()
    Engine.physics_ticks_per_second = saved_tick
    get_tree().paused = false
    if scene is Node3D:
        inspect()
        var old_eye := eye
        var other := Node2D.new()
        get_tree().root.add_child(other)
        get_tree().current_scene=other
        get_tree().root.remove_child(scene)
        # Start a new scene without the Web transport in this headless test.
        begin_scene(other,"second")
        out["new_camera"] = (not is_instance_valid(old_eye) or old_eye.is_queued_for_deletion()) and not is_instance_valid(eye) and last.camera=="2d"
        get_tree().root.add_child(scene)
        get_tree().current_scene=scene
        get_tree().paused=false
        other.free()
    return out
