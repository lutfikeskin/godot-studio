# Screen-space selection and move handles. Geometry captured on press is pure
# data: motion never needs to read the node, camera, or any child again.
extends RefCounted

const CENTER := 3
const LENGTH := 52.0
const SHADOW := Color("0a1b2deb")
const ACCENT := Color("87ffda")
const COLORS := [Color("ff6977"), Color("77ed94"), Color("6ab6ff"), Color("ecfff9")]
const MAX_CHILDREN := 16
const MAX_POINTS := 128

static func _visible(node: Node) -> bool:
    if not is_instance_valid(node) or not node.is_inside_tree() or node.is_queued_for_deletion():
        return false
    if node is Node2D:
        return node.is_visible_in_tree() and (node.visibility_layer & node.get_viewport().canvas_cull_mask) != 0
    return node is Node3D and node.is_visible_in_tree()

static func _canvas(node: Node2D) -> Dictionary:
    var canvas := node.get_canvas_transform()
    if not canvas.is_finite() or is_zero_approx(canvas.determinant()) or node.global_transform.determinant() == 0:
        return {}
    var inverse := canvas.affine_inverse()
    if not inverse.is_finite():
        return {}
    return {"canvas":canvas, "center":canvas * node.global_position, "axes":[canvas.x, canvas.y],
        "right":inverse.x, "down":inverse.y, "rate":Vector3.ZERO}

static func _spatial(node: Node3D, eye: Camera3D, size: Vector2) -> Dictionary:
    if not is_instance_valid(eye) or not eye.is_inside_tree() or eye.is_queued_for_deletion() or eye == node:
        return {}
    if not eye.is_current() or eye.get_viewport() != node.get_viewport() or eye.get_viewport().disable_3d:
        return {}
    if node is VisualInstance3D and (node.layers & eye.cull_mask) == 0:
        return {}
    if not eye.global_transform.is_finite() or node.global_basis.determinant() == 0 or eye.global_basis.determinant() == 0:
        return {}
    var camera := eye.get_camera_transform()
    var at := camera.basis.transposed() * (node.global_position - camera.origin)
    var depth := -at.z
    if not at.is_finite() or depth < eye.near or depth > eye.far or depth <= 0:
        return {}
    var projection := eye.get_camera_projection()
    var ortho := eye.projection == Camera3D.PROJECTION_ORTHOGONAL
    var pixels := Vector2(projection.x.x, -projection.y.y) * size * 0.5
    var rate := Vector3.ZERO
    if not ortho:
        pixels /= depth
        rate = -camera.basis.z / depth
    if not pixels.is_finite() or pixels.x <= 0 or pixels.y >= 0:
        return {}
    # Project the tangent, not an arbitrary unit step that can cross the eye.
    # rate[i] is the fractional change of depth per world unit on axis i.
    var axes: Array[Vector2] = []
    for i in 3:
        var tangent := Vector2(camera.basis.x[i], camera.basis.y[i]) - Vector2(at.x, at.y) * rate[i]
        axes.append(Vector2.ZERO if tangent.length_squared() < 0.025 else tangent * pixels)
    return {"center":eye.unproject_position(node.global_position), "axes":axes, "rate":rate,
        "right":camera.basis.x / pixels.x, "down":camera.basis.y / pixels.y,
        "depth":depth, "near":eye.near, "far":eye.far,
        "camera":camera, "projection":projection, "eye":eye.get_instance_id()}

static func handles(node: Node, eye: Camera3D) -> Dictionary:
    if not _visible(node) or not node.global_transform.is_finite():
        return {}
    var view := node.get_viewport().get_visible_rect()
    if not view.has_area():
        return {}
    var g := _canvas(node) if node is Node2D else _spatial(node, eye, view.size)
    if g.is_empty() or not g.center.is_finite() or not view.has_point(g.center):
        return {}
    if not g.right.is_finite() or not g.down.is_finite() or not g.rate.is_finite():
        return {}
    # Suppress both arrows when their heads would coincide. Opposite rays
    # are distinct; less severe overlaps are resolved by hit distance.
    for i in g.axes.size():
        var axis: Vector2 = g.axes[i]
        if not is_finite(axis.length_squared()):
            return {}
        for j in i:
            if axis.normalized().dot(g.axes[j].normalized()) > 0.966:
                g.axes[i] = Vector2.ZERO
                g.axes[j] = Vector2.ZERO
    g.view = view
    g.scale = clampf((32.0 + 0.055 * minf(view.size.x, view.size.y)) / LENGTH, 0.75, 3.0)
    return g

static func hit(g: Dictionary, point: Vector2) -> int:
    if g.is_empty() or not point.is_finite() or not g.view.has_point(point):
        return -1
    var p: Vector2 = (point - g.center) / g.scale
    if maxf(absf(p.x), absf(p.y)) <= 8.5:
        return CENTER
    var best := INF
    var second := INF
    var id := -1
    for i in g.axes.size():
        var dir: Vector2 = g.axes[i].normalized()
        if dir == Vector2.ZERO:
            continue
        var distance := p.distance_to(dir * clampf(p.dot(dir), 8.5, LENGTH))
        if distance < best:
            second = best
            best = distance
            id = i
        else:
            second = minf(second, distance)
    if best > 7.0 or (second <= 7.0 and second - best < 2.5):
        return -1
    return id

static func delta(g: Dictionary, handle: int, offset: Vector2) -> Variant:
    if g.is_empty() or not offset.is_finite():
        return null
    if handle == CENTER:
        var shift: Variant = g.right * offset.x + g.down * offset.y
        return shift if shift.is_finite() else null
    if handle < 0 or handle >= g.axes.size():
        return null
    var axis: Vector2 = g.axes[handle]
    if axis.length_squared() == 0:
        return null
    # Invert perspective exactly: the projected displacement along an axis
    # after moving t world units is axis * t / (1 + rate * t).
    var linear := offset.dot(axis) / axis.length_squared()
    var divisor: float = 1.0 - g.rate[handle] * linear
    if not is_finite(linear) or divisor <= 0:
        return null
    if g.has("depth") and (g.depth / divisor < g.near or g.depth / divisor > g.far):
        return null
    var result: Variant = Vector3.ZERO if g.has("depth") else Vector2.ZERO
    result[handle] = linear / divisor
    return result if result.is_finite() else null

static func _polygon(points: PackedVector2Array) -> Rect2:
    if points.is_empty() or points.size() > MAX_POINTS:
        return Rect2()
    var rect := Rect2(points[0], Vector2.ZERO)
    for p in points:
        rect = rect.expand(p)
    return rect

static func _rect(node: Node2D) -> Rect2:
    if node is Sprite2D and node.texture:
        return node.get_rect()
    if node is AnimatedSprite2D:
        var frames: SpriteFrames = node.sprite_frames
        if frames and frames.has_animation(node.animation) and node.frame < frames.get_frame_count(node.animation):
            var texture := frames.get_frame_texture(node.animation, node.frame)
            if texture:
                var size := texture.get_size()
                return Rect2(node.offset - size * 0.5 if node.centered else node.offset, size)
    if node is Line2D:
        var line := _polygon(node.points)
        return line.grow(node.width * 0.5) if line.size != Vector2.ZERO else line
    if node is Polygon2D:
        var rect := _polygon(node.polygon)
        rect.position += node.offset
        return rect
    if node is CollisionPolygon2D:
        return _polygon(node.polygon)
    if node is CollisionShape2D:
        var shape: Shape2D = node.shape
        if shape is ConvexPolygonShape2D:
            return _polygon(shape.points)
        if shape is RectangleShape2D or shape is CircleShape2D or shape is CapsuleShape2D or shape is SegmentShape2D:
            return shape.get_rect()
    return Rect2()

static func _box(node: Node3D) -> AABB:
    # Native, cached bounds only. Never request mesh arrays or debug meshes.
    if node is MeshInstance3D or node is SpriteBase3D:
        return node.get_aabb()
    if node is CollisionPolygon3D:
        var rect := _polygon(node.polygon)
        if rect.has_area():
            return AABB(Vector3(rect.position.x, rect.position.y, -node.depth * 0.5), Vector3(rect.size.x, rect.size.y, node.depth))
    if node is CollisionShape3D:
        var shape: Shape3D = node.shape
        var extent := Vector3.ZERO
        if shape is BoxShape3D:
            extent = shape.size * 0.5
        elif shape is SphereShape3D:
            extent = Vector3.ONE * shape.radius
        elif shape is CylinderShape3D or shape is CapsuleShape3D:
            extent = Vector3(shape.radius, shape.height * 0.5, shape.radius)
        return AABB(-extent, extent * 2.0)
    return AABB()

# World Rect2 (before the canvas transform) or world AABB, null if unknown.
# Only sample direct children that would actually follow the selection.
static func bounds(node: Node, eye: Camera3D = null) -> Variant:
    if not _visible(node):
        return null
    var total: Variant = null
    for i in range(-1, mini(node.get_child_count(), MAX_CHILDREN)):
        var item := node if i == -1 else node.get_child(i)
        if i != -1 and (not _visible(item) or item.top_level):
            continue
        var part: Variant
        if node is Node2D and item is Node2D:
            var rect := _rect(item)
            if rect.size == Vector2.ZERO:
                continue
            part = item.global_transform * rect
        elif node is Node3D and item is Node3D:
            if item is VisualInstance3D and is_instance_valid(eye) and (item.layers & eye.cull_mask)==0:
                continue
            var box := _box(item)
            if box.size == Vector3.ZERO:
                continue
            part = item.global_transform * box
        else:
            continue
        if part.is_finite():
            total = part if total == null else total.merge(part)
    return total if total != null and total.is_finite() else null

static func _screen_rect(node: Node, eye: Camera3D) -> Rect2:
    var area: Variant = bounds(node,eye)
    var rect := Rect2()
    if area is Rect2:
        return node.get_canvas_transform() * area
    if area is AABB:
        for i in 8:
            var corner: Vector3 = area.get_endpoint(i)
            if eye.is_position_behind(corner):
                return Rect2()
            var point := eye.unproject_position(corner)
            rect = Rect2(point, Vector2.ZERO) if i == 0 else rect.expand(point)
    return rect

static func _outline(marker: Node2D, rect: Rect2, view: Rect2, scale: float) -> void:
    if not rect.is_finite() or rect.size == Vector2.ZERO or not view.intersects(rect):
        return
    if rect.size.x > view.size.x * 2 or rect.size.y > view.size.y * 2:
        return
    rect = rect.grow(4.0 * scale)
    var arm := minf(11.0 * scale, 0.32 * minf(rect.size.x, rect.size.y))
    marker.draw_rect(rect, Color(ACCENT, 0.48), false, scale, true)
    for x in [-1, 1]:
        for y in [-1, 1]:
            var corner := rect.get_center() - rect.size * Vector2(x, y) * 0.5
            var bracket := PackedVector2Array([corner + Vector2(x * arm, 0), corner, corner + Vector2(0, y * arm)])
            marker.draw_polyline(bracket, SHADOW, 4.0 * scale, true)
            marker.draw_polyline(bracket, ACCENT, 1.8 * scale, true)

static func _color(id: int, active: int, hover: int) -> Color:
    if id == active:
        return Color("ffdc70")
    if active < 0 and id == hover:
        return ACCENT if id == CENTER else COLORS[id].lightened(0.46)
    return COLORS[id]

static func _arrow(marker: Node2D, center: Vector2, dir: Vector2, scale: float, color: Color) -> void:
    var tip := center + dir * LENGTH * scale
    var base := tip - dir * 12.0 * scale
    var wing := dir.orthogonal() * 5.6 * scale
    var head := PackedVector2Array([base + wing, tip, base - wing])
    marker.draw_line(center, base, SHADOW, 5.5 * scale, true)
    marker.draw_polyline(PackedVector2Array([base + wing, tip, base - wing, base + wing]), SHADOW, 3.5 * scale, true)
    marker.draw_line(center, base, color, 2.6 * scale, true)
    marker.draw_colored_polygon(head, color)

static func draw(marker: Node2D, node: Node, eye: Camera3D, active: int, hover: int, movable: bool) -> void:
    var g := handles(node, eye)
    if g.is_empty():
        return
    var center: Vector2 = g.center
    var scale: float = g.scale
    _outline(marker, _screen_rect(node, eye), g.view, scale)
    if not movable:
        marker.draw_circle(center, 8.0 * scale, SHADOW, false, 4.0 * scale, true)
        marker.draw_circle(center, 8.0 * scale, ACCENT, false, 1.8 * scale, true)
        marker.draw_circle(center, 2.0 * scale, ACCENT)
        return
    for i in g.axes.size():
        var axis: Vector2 = g.axes[i]
        if axis != Vector2.ZERO:
            _arrow(marker, center, axis.normalized(), scale, _color(i, active, hover))
    var box := Rect2(center - Vector2.ONE * 5.5 * scale, Vector2.ONE * 11.0 * scale)
    marker.draw_rect(box.grow(2.0 * scale), SHADOW)
    marker.draw_rect(box, _color(CENTER, active, hover))
    marker.draw_rect(box.grow(-3.0 * scale), SHADOW)
