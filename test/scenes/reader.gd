# Test harness only. No Studio scripts in the actual fixture scenes.
extends SceneTree
const Probe = preload("res://scene_probe.gd")

func _initialize() -> void:
    call_deferred("verify")

func verify() -> void:
    root.size = Vector2i(640,360)
    root.notification(Node.NOTIFICATION_WM_MOUSE_ENTER)
    for entry in [["map",[[160,100],[400,100],[603,305]]],["station",[[320,180],[418,180],[620,330]]]]:
        var resource: PackedScene = load("res://"+entry[0]+".tscn")
        var scene := resource.instantiate()
        root.add_child(scene)
        current_scene = scene
        await process_frame
        await physics_frame
        await physics_frame
        var run_id := str(OS.get_process_id())+"-"+str(scene.get_instance_id())
        var snapshot := Probe.snapshot(scene,run_id)
        var samples := []
        for coords in entry[1]:
            var pos := Vector2(coords[0],coords[1])
            var motion := InputEventMouseMotion.new()
            motion.position = pos
            motion.global_position = pos
            root.push_input(motion,true)
            await process_frame
            await physics_frame
            samples.append(Probe.pick(scene,pos))
        if entry[0] == "station":
            # Negative control: same viewport point, same camera, no GUI cover.
            # Mutate only the disposable test fixture, never the probe target in production.
            scene.get_node("HUD/Status").hide()
            var center := Vector2(320,180)
            var again := InputEventMouseMotion.new()
            again.position = center
            again.global_position = center
            root.push_input(again, true)
            await process_frame
            await physics_frame
            samples.append(Probe.pick(scene,center))
        var lens := load("res://mock.gd").new() as Node
        root.add_child(lens)
        var results: Dictionary = lens.check(scene,scene.get_node("Dock/TideSwitch" if entry[0]=="map" else "Deck/RightConsole"))
        lens.free()
        print("STUDIO_PROBE ",JSON.stringify({"snapshot":snapshot,"picks":samples,"lens":results}))
        current_scene = null
        scene.queue_free()
        await process_frame
    quit()
