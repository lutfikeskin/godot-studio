# One-shot autoload in a fresh Web game, never in the editor or Inspect.
extends Node

const KEYS := {
    "ArrowLeft": KEY_LEFT, "ArrowRight": KEY_RIGHT, "ArrowUp": KEY_UP,
    "ArrowDown": KEY_DOWN, "Space": KEY_SPACE, "Enter": KEY_ENTER,
}

const FRAME_SIDE := 640
const FRAME_PIXELS := 230400

var transport
var callback: JavaScriptObject
var run := ""
var accepting_start := false
var hidden_chars := RegEx.create_from_string(r"[\p{Cc}\p{Cf}\p{Cs}\x{2028}\x{2029}]")
var invalid_path_chars := RegEx.create_from_string(r"[^\p{L}\p{M}\p{N}_ /-]")

func bind_transport() -> void:
    transport = JavaScriptBridge.get_interface("StudioTransport")
    callback = JavaScriptBridge.create_callback(receive)
    transport.bind(callback)

func _ready() -> void:
    process_mode = Node.PROCESS_MODE_ALWAYS
    bind_transport()
    run = String(transport.token)

func _process(_delta: float) -> void:
    var scene := get_tree().current_scene
    if scene and scene.is_node_ready():
        set_process(false)
        accepting_start = true
        emit({"type":"ready"})

func emit(packet: Dictionary) -> void:
    packet.run = run
    transport.send(JSON.stringify(packet, "", false, true))

func receive(args: Array) -> void:
    if not accepting_start or args.size() != 1 or not args[0] is String:
        return
    var msg = JSON.parse_string(args[0])
    if not msg is Dictionary or msg.get("channel") != "host.1" or msg.get("run") != run or msg.get("op") != "start":
        return
    accepting_start = false
    if not valid_steps(msg.get("steps")):
        emit({"type":"error", "message":"Unsupported playtest steps."})
        return
    if msg.has("frames") and not valid_frames(msg.frames, msg.steps):
        emit({"type":"error", "message":"Unsupported playtest frames."})
        return
    # JSON numbers are floats. Normalize only after checking every index.
    var frames := PackedInt32Array(msg.get("frames", []))
    var start := Time.get_ticks_msec()
    # Never dispatch input on the JavaScript callback stack.
    await get_tree().process_frame
    play(msg.steps, start, frames)

func key_code(key: String) -> int:
    if key.length() == 1 and key in "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789":
        return key.unicode_at(0)
    return KEYS.get(key, KEY_NONE)

func integer_in(value: Variant, low: int, high: int) -> bool:
    return typeof(value) in [TYPE_FLOAT, TYPE_INT] and low <= value and value <= high and value == int(value)

func valid_keys(keys: Variant) -> bool:
    if not keys is Array or keys.is_empty() or keys.size() > 3:
        return false
    for key in keys:
        if not key is String or key_code(key) == KEY_NONE or keys.count(key) != 1:
            return false
    return true

func valid_check(step: Dictionary) -> bool:
    var path = step.get("path")
    if not path is String or path.length() > 240 or path.to_utf16_buffer().size() > 480:
        return false
    if path != ".":
        if invalid_path_chars.search(path):
            return false
        for part in path.split("/"):
            if part.is_empty() or part.begins_with(" ") or part.ends_with(" "):
                return false
    var value = step.get("value")
    var cmp = step.get("cmp")
    if not cmp is String:
        return false
    match step.get("property"):
        "exists", "visible":
            return value is bool and cmp == "eq"
        "text":
            if not value is String or observed_text(value) == null:
                return false
            return cmp == "eq" or (cmp == "contains" and not value.is_empty())
        "x", "y", "z":
            return typeof(value) in [TYPE_FLOAT, TYPE_INT] and absf(value) <= 1e8 and cmp in ["eq", "gte", "lte"]
    return false

func valid_steps(steps: Variant) -> bool:
    if not steps is Array or steps.is_empty() or steps.size() > 24:
        return false
    var budget := 0
    for step in steps:
        if not step is Dictionary:
            return false
        var minimum := 0
        match step.get("op"):
            "press":
                if step.size() != 3 or not step.get("key") is String or key_code(step.key) == KEY_NONE:
                    return false
                minimum = 40
            "drive":
                if step.size() != 7 or not valid_keys(step.get("keys")) or not valid_check(step):
                    return false
                minimum = 40
            "wait":
                if step.size() != 2:
                    return false
                minimum = 1
            "click":
                if step.size() != 3 or not integer_in(step.get("x"), 0, 4095) or not integer_in(step.get("y"), 0, 4095):
                    return false
                continue
            "check":
                if step.size() != 6 or not valid_check(step):
                    return false
            _:
                return false
        if not integer_in(step.get("ms"), minimum, 5000):
            return false
        budget += int(step.ms)
    return budget <= 15000 and steps.back().op == "check"

func valid_frames(frames: Variant, steps: Array) -> bool:
    if not frames is Array or frames.is_empty() or frames.size() > 3:
        return false
    var previous := -1
    for index in frames:
        if not integer_in(index, previous + 1, steps.size() - 1) or steps[int(index)].op != "check":
            return false
        previous = int(index)
    return true

func play(steps: Array, start: int, frames: PackedInt32Array) -> void:
    for index in steps.size():
        var step: Dictionary = steps[index]
        var packet := {"type":"step", "index":index}
        var matched := true
        match step.op:
            "press":
                for down in [true, false]:
                    await dispatch(key_event(step.key, down), int(step.ms) if down else 0)
            "drive":
                packet.before = observe(step.path, step.property)
                if packet.before == null or matches_check(packet.before, step):
                    emit({"type":"error", "message":"Drive requires an observable, unmet condition."})
                    return
                packet.actual = await drive(step, packet.before)
                matched = matches_check(packet.actual, step)
            "wait":
                await wait_until(Time.get_ticks_msec() + int(step.ms))
            "click":
                var point := Vector2(step.x, step.y)
                if not get_viewport().get_visible_rect().has_point(point):
                    emit({"type":"error", "message":"Click outside the game viewport."})
                    return
                await click(point)
            "check":
                var deadline := Time.get_ticks_msec() + int(step.ms)
                while true:
                    # Observe on the same completed draw as the requested pixels,
                    # not before the game updates its idle-loop transforms.
                    if index in frames and not await draw_boundary():
                        emit({"type":"error", "message":"Playtest frame unavailable."})
                        return
                    packet.actual = observe(step.path, step.property)
                    matched = matches_check(packet.actual, step)
                    if matched or Time.get_ticks_msec() >= deadline:
                        break
                    if index not in frames:
                        await get_tree().process_frame
                        if Time.get_ticks_msec() > deadline:
                            break
        packet.elapsed = Time.get_ticks_msec() - start
        if index in frames:
            var image := rendered_frame()
            if not emit_capture(index, image):
                emit({"type":"error", "message":"Playtest frame unavailable."})
                return
        emit(packet)
        if not matched:
            break
        # Never dispatch the next key or click from frame_post_draw. The
        # idle loop must see just_pressed as well as the physics loop.
        if index in frames and index + 1 < steps.size():
            await get_tree().process_frame
    emit({"type":"done"})

func draw_boundary() -> bool:
    # Only the transient Web game. The headless renderer has no draw signal.
    if not OS.has_feature("web"):
        return false
    await RenderingServer.frame_post_draw
    return true

func rendered_frame() -> Image:
    var texture := get_viewport().get_texture()
    return texture.get_image() if texture else null

func emit_capture(index: int, image: Image) -> bool:
    if not image or image.is_empty() or image.is_compressed():
        return false
    # Work only on the readback copy, never resize or reconfigure the viewport.
    var width := image.get_width()
    var height := image.get_height()
    var scale := minf(float(FRAME_SIDE) / maxi(width, height), sqrt(float(FRAME_PIXELS) / (width * height)))
    if scale < 1.0:
        width = maxi(1, floori(width * scale))
        height = maxi(1, floori(height * scale))
        image.resize(width, height, Image.INTERPOLATE_BILINEAR)
    if image.has_mipmaps():
        image.clear_mipmaps()
    image.convert(Image.FORMAT_RGB8)
    if image.get_size() != Vector2i(width, height) or image.get_format() != Image.FORMAT_RGB8:
        return false
    var data := image.get_data()
    if data.size() != width * height * 3:
        return false
    var rgb := Marshalls.raw_to_base64(data)
    if rgb.length() != width * height * 4:
        return false
    emit({"type":"capture", "index":index, "width":width, "height":height, "rgb":rgb})
    return true

func wait_until(deadline: int) -> void:
    while Time.get_ticks_msec() < deadline:
        await get_tree().process_frame

func key_event(key: String, down: bool) -> InputEventKey:
    var code := key_code(key)
    var event := InputEventKey.new()
    event.keycode = code
    event.physical_keycode = code
    event.key_label = code
    event.pressed = down
    if down and code < 128:
        event.unicode = String.chr(code).to_lower().unicode_at(0)
    return event

func send_keys(keys: Array, down: bool) -> void:
    for key in keys:
        Input.parse_input_event(key_event(key, down))
    Input.flush_buffered_events()

func drive(step: Dictionary, before: Variant) -> Variant:
    var deadline := Time.get_ticks_msec() + int(step.ms)
    var actual: Variant = before
    send_keys(step["keys"], true)
    while true:
        await get_tree().process_frame
        # A slow frame might already be too late. Keep the last in-budget
        # observation (before if even the first frame missed the deadline).
        if Time.get_ticks_msec() >= deadline:
            break
        actual = observe(step.path, step.property)
        if actual == null or matches_check(actual, step):
            break
    # Release immediately, even when idle matched before physics could see
    # the press. Wait for both loops only with the keys already up.
    send_keys(step["keys"], false)
    await get_tree().physics_frame
    await get_tree().process_frame
    return actual

func dispatch(event: InputEvent, hold_ms: int) -> void:
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    # Dispatch before _process and keep each edge through a complete physics
    # tick, even when a slow frame exceeds the requested hold duration.
    var deadline := Time.get_ticks_msec() + hold_ms
    await get_tree().physics_frame
    await get_tree().process_frame
    await wait_until(deadline)

func click(point: Vector2) -> void:
    # parse_input_event receives window pixels, before Godot undoes stretch.
    var pixel := get_viewport().get_final_transform() * point
    var motion := InputEventMouseMotion.new()
    motion.position = pixel
    motion.global_position = pixel
    Input.parse_input_event(motion)
    for down in [true, false]:
        var button := InputEventMouseButton.new()
        button.position = pixel
        button.global_position = pixel
        button.button_index = MOUSE_BUTTON_LEFT
        button.button_mask = MOUSE_BUTTON_MASK_LEFT if down else 0
        button.pressed = down
        await dispatch(button, 0)

# Match the report's plain-text and numeric bounds. Never truncate (that
# could turn a mismatch into an exact match). JS counts UTF-16 code units.
func observed_text(value: String) -> Variant:
    if value.length() > 300 or value.to_utf16_buffer().size() > 600 or hidden_chars.search(value):
        return null
    return value

func observe(path: String, property: String) -> Variant:
    var scene := get_tree().current_scene
    if not scene or not scene.is_node_ready():
        return null
    var node := scene.get_node_or_null(NodePath(path))
    if property == "exists":
        return node != null
    # Use only statically typed native accessors, never get(property) or
    # get_indexed(), which could run a script-defined getter.
    match property:
        "visible":
            if node is CanvasItem:
                return (node as CanvasItem).is_visible_in_tree()
            if node is Node3D:
                return (node as Node3D).is_visible_in_tree()
        "text":
            if node is Label:
                return observed_text((node as Label).get_text())
            if node is RichTextLabel:
                return observed_text((node as RichTextLabel).get_text())
            if node is Button:
                return observed_text((node as Button).get_text())
        "x", "y", "z":
            var axis := ["x", "y", "z"].find(property)
            var coordinate := NAN
            if node is Node2D and axis < 2:
                coordinate = (node as Node2D).get_global_transform().origin[axis]
            elif node is Node3D:
                coordinate = (node as Node3D).get_global_transform().origin[axis]
            if is_finite(coordinate) and absf(coordinate) <= 1e8:
                return coordinate
    return null

func matches_check(actual: Variant, step: Dictionary) -> bool:
    # valid_check already constrains the operand types for each comparison.
    if actual == null:
        return false
    match step.cmp:
        "eq": return actual == step.value
        "contains": return step.value in actual
        "gte": return actual >= step.value
        "lte": return actual <= step.value
    return false
