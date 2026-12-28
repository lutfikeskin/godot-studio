extends SceneTree
func _initialize():
    change_scene_to_file(ProjectSettings.get_setting("application/run/main_scene"))
    go()
func go():
    await scene_changed
    await process_frame
    print("ACTOR ",current_scene.get_node("Pilot").scene_file_path)
    for down in [true, false]:
        var event := InputEventKey.new()
        event.pressed = down
        event.keycode = KEY_RIGHT
        event.physical_keycode = KEY_RIGHT
        Input.parse_input_event(event)
        Input.flush_buffered_events()
        await create_timer(2.15 if down else 0.35).timeout
    print("POSITION ",current_scene.get_node("Pilot").position.x," Victory ",current_scene.has_node("Victory")," HUD ",current_scene.get_node("HUD/Status").text)
    quit()
