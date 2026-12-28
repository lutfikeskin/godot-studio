# Real projection, canvas and drawing APIs in a disposable headless project.
extends SceneTree

const Gizmo := preload("res://__studio/move_gizmo.gd")
var failed := false
var painted := false

func _initialize() -> void:
    create_timer(3.0).timeout.connect(quit.bind(1))
    call_deferred("verify")

func check(ok: bool, label: String) -> void:
    if not ok:
        printerr("GIZMO_FAIL ", label)
        failed = true

func canvas_cases(eye: Camera3D) -> bool:
    var layer := CanvasLayer.new()
    root.add_child(layer)
    var node := Node2D.new()
    node.position = Vector2(260, 125)
    node.rotation = 0.35
    layer.add_child(node)
    var g := Gizmo.handles(node, null)
    check(g.center == node.position, "canvas center")
    check(Gizmo.hit(g, g.center + Vector2(8, 8)) == 3, "center square")
    check(Gizmo.hit(g, g.center + Vector2(48, 3)) == 0, "world X right")
    check(Gizmo.hit(g, g.center + Vector2(0, 23)) == 1, "world Y down")
    check(Gizmo.hit(g, g.center + Vector2(65, 0)) == -1, "past tip")
    check(Gizmo.hit(g, g.center - Vector2(21, 0)) == -1, "behind arrow")
    check(Gizmo.delta(g, 2, Vector2.ONE) == null, "no canvas Z")
    check(Gizmo.delta(g, 3, Vector2(INF, 0)) == null, "reject nonfinite motion")
    node.position = Vector2(3, 10)
    layer.transform = Transform2D(Vector2(0, 2), Vector2(-3, 0), Vector2(360, 120))
    g = Gizmo.handles(node, eye)
    check(g.center == Vector2(330, 126), "CanvasLayer over 3D")
    check(Gizmo.hit(g, g.center + Vector2(0, 32)) == 0, "rotated canvas X")
    check(Gizmo.hit(g, g.center + Vector2(-32, 0)) == 1, "rotated canvas Y")
    layer.transform = Transform2D(Vector2.RIGHT, Vector2.RIGHT.rotated(PI / 6), Vector2(110, 90))
    check(Gizmo.delta(g, 3, Vector2(-15, 8)) == Vector2(4, 5), "frozen canvas inverse")
    check(Gizmo.delta(g, 0, Vector2(-15, 8)) == Vector2(4, 0), "ignore perpendicular motion")
    g = Gizmo.handles(node, eye)
    check(Gizmo.hit(g, g.center + Vector2(20, 0).rotated(PI / 12)) == -1, "ambiguous shafts")
    check(Gizmo.hit(g, g.center + Vector2(12, 0)) == 0, "closer shaft wins")
    layer.hide()
    check(Gizmo.handles(node, eye).is_empty(), "invisible canvas")
    layer.show()
    layer.transform = Transform2D(Vector2.RIGHT, Vector2.RIGHT, Vector2(100, 90))
    check(Gizmo.handles(node, eye).is_empty(), "singular canvas")
    layer.transform = Transform2D.IDENTITY
    node.position = Vector2(-1000, 0)
    check(Gizmo.handles(node, null).is_empty(), "offscreen")
    layer.free()
    return true

func projection_cases(eye: Camera3D, node: Node3D) -> bool:
    eye.position = Vector3(5, 4, 9)
    eye.look_at(Vector3.ZERO)
    eye.h_offset = 0.2
    eye.v_offset = -0.36
    node.position = Vector3(0.3, -0.2, 0)
    for mode in [Camera3D.PROJECTION_PERSPECTIVE, Camera3D.PROJECTION_ORTHOGONAL, Camera3D.PROJECTION_FRUSTUM]:
        eye.projection = mode
        eye.keep_aspect = Camera3D.KEEP_WIDTH if mode == Camera3D.PROJECTION_ORTHOGONAL else Camera3D.KEEP_HEIGHT
        eye.size = 0.08 if mode == Camera3D.PROJECTION_FRUSTUM else 12.0
        eye.frustum_offset = Vector2(0.01, -0.008)
        var g := Gizmo.handles(node, eye)
        check(g.center.distance_to(eye.unproject_position(node.position)) < 0.001, "screen center")
        for i in 3:
            var step := Vector3.ZERO
            step[i] = 1.25
            var screen: Vector2 = eye.unproject_position(node.position + step) - g.center
            check(Gizmo.hit(g, g.center + screen.normalized() * 42) == i, "projected axis %d" % i)
            var offset := screen + screen.orthogonal().normalized() * 8.0
            check(Gizmo.delta(g, i, offset).distance_to(step) < 0.0001, "axis round-trip %d" % i)
        var drag := Vector2(35, -26)
        var move: Vector3 = Gizmo.delta(g, 3, drag)
        check(absf(move.dot(eye.global_basis.z)) < 0.0001, "constant depth")
        check(eye.unproject_position(node.position + move).distance_to(g.center + drag) < 0.001, "free drag")
    eye.set_perspective(50, 0.05, 100)
    eye.h_offset = 0
    eye.v_offset = 0
    node.position = Vector3.ZERO
    eye.position = Vector3(5, 0, -5)
    eye.look_at(Vector3.ZERO)
    var overlap := Gizmo.handles(node, eye)
    check(Gizmo.hit(overlap, overlap.center + Vector2(-32, 0)) == -1, "overlapping X and Z")
    eye.rotation = Vector3.ZERO
    eye.position = Vector3(0, 0, 10)
    var first := Gizmo.handles(node, eye)
    check(Gizmo.delta(first, 2, Vector2.ONE) == null, "axis along view hidden")
    eye.position.z = 20
    var far := Gizmo.handles(node, eye)
    var pointer := Vector2(48, 0)
    check(Gizmo.hit(first, first.center + pointer) == 0 and Gizmo.hit(far, far.center + pointer) == 0, "constant radius")
    check(is_equal_approx(Gizmo.delta(first, 0, pointer).x * 2, Gizmo.delta(far, 0, pointer).x), "depth scaling")
    node.position.z = 21
    check(Gizmo.handles(node, eye).is_empty(), "behind camera")
    node.position.z = -100
    check(Gizmo.handles(node, eye).is_empty(), "beyond far plane")
    node.position.z = 0
    check(Gizmo.handles(node, null).is_empty(), "missing camera")
    root.size = Vector2i(1152, 648)
    var large := Gizmo.handles(node, eye)
    check(Gizmo.hit(large, large.center + Vector2(66, 0)) == 0, "larger logical viewport")
    return true

func bounds_cases(body: Node2D, model: Node3D) -> bool:
    var texture := PlaceholderTexture2D.new()
    texture.size = Vector2(100, 60)
    var sprite := Sprite2D.new()
    sprite.texture = texture
    sprite.hframes = 2
    body.add_child(sprite)
    check(Gizmo.bounds(body) == Rect2(75, 70, 50, 60), "sprite frame bounds")
    sprite.free()
    var polygon := Polygon2D.new()
    polygon.offset = Vector2(2, 3)
    polygon.polygon = PackedVector2Array([Vector2(-4, -2), Vector2(10, 7), Vector2(1, 9)])
    body.add_child(polygon)
    check(Gizmo.bounds(body) == Rect2(98, 101, 14, 11), "polygon offset")
    var many := PackedVector2Array()
    for i in 512:
        many.append(Vector2.RIGHT.rotated(TAU * i / 512))
    polygon.polygon = many
    check(Gizmo.bounds(body) == null, "polygon cap")
    polygon.free()
    var collider := CollisionShape2D.new()
    var rectangle := RectangleShape2D.new()
    rectangle.size = Vector2(20, 8)
    collider.shape = rectangle
    collider.position = Vector2(11, -5)
    body.add_child(collider)
    check(Gizmo.bounds(body) == Rect2(101, 91, 20, 8), "world collision bounds")
    var mesh := MeshInstance3D.new()
    var box := BoxMesh.new()
    box.size = Vector3(2, 4, 6)
    mesh.mesh = box
    mesh.position = Vector3.UP
    model.add_child(mesh)
    var solid := CollisionShape3D.new()
    var sphere := SphereShape3D.new()
    sphere.radius = 1
    solid.shape = sphere
    solid.position = Vector3(2, 0, 0)
    model.add_child(solid)
    check(Gizmo.bounds(model) == AABB(Vector3(-1, -1, -3), Vector3(4, 4, 6)), "merged mesh and collider")
    mesh.hide()
    solid.top_level = true
    for i in 16:
        model.add_child(Node.new())
    var distant := MeshInstance3D.new()
    distant.mesh = box
    model.add_child(distant)
    check(Gizmo.bounds(model) == null, "ignore hidden, independent and excess children")
    mesh.show()
    solid.top_level = false
    return true

func verify() -> void:
    root.size = Vector2i(640, 360)
    var eye := Camera3D.new()
    var body := Node2D.new()
    var model := Node3D.new()
    var marker := Node2D.new()
    body.position = Vector2(100, 100)
    for item in [eye, body, model, marker]:
        root.add_child(item)
    check(Gizmo.handles(root, eye).is_empty() and Gizmo.hit({}, Vector2.ZERO) == -1, "unsupported node")
    check(canvas_cases(eye), "canvas cases completed")
    check(projection_cases(eye, model), "projection cases completed")
    check(bounds_cases(body, model), "bounds cases completed")
    marker.draw.connect(func():
        Gizmo.draw(marker, body, null, -1, 0, true)
        Gizmo.draw(marker, model, eye, 1, -1, true)
        Gizmo.draw(marker, body, eye, -1, -1, false)
        painted = true
    )
    marker.queue_redraw()
    await process_frame
    await process_frame
    check(painted, "draw callback")
    if not failed:
        print("GIZMO_OK")
    quit(1 if failed else 0)
