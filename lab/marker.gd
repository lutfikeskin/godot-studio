extends Node
var stamp: ColorRect
var lab

func _process(_delta:float) -> void:
    var scene = get_tree().current_scene
    if not is_instance_valid(scene) or not scene.is_node_ready():
        return
    if not stamp:
        stamp = ColorRect.new()
        stamp.size = Vector2(20,20)
        stamp.mouse_filter = Control.MOUSE_FILTER_IGNORE
        scene.get_node("HUD").add_child(stamp)
        lab = JavaScriptBridge.get_interface("StudioLab")
        RenderingServer.frame_post_draw.connect(sample)
    stamp.position = Vector2(get_viewport().size.x-28,8)
    stamp.color = Color.WHITE if scene.chosen == "Beacon" else Color.BLACK

func sample() -> void:
    if lab:
        lab.sample()
