extends Area2D
signal tide_changed(active: bool)

# Exercise a live runtime-only child using a normal player action.
func _unhandled_key_input(event: InputEvent) -> void:
    if event.is_action_pressed("ui_accept"):
        var flag := get_node_or_null("TideFlag")
        if flag:
            flag.queue_free()
        else:
            var created := Node2D.new()
            created.name = "TideFlag"
            add_child(created)
