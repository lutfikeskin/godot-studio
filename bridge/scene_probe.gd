# Read-only inspection of an explicitly supplied, running scene. No RPC, arbitrary
# property reads, script calls, object mutation, or writes to project files.
extends RefCounted

const NODE_LIMIT := 2000

static func _path(node: Node) -> String:
    return str(node.get_path()) if node and node.is_inside_tree() else ""

static func _script(node: Node) -> String:
    var code: Script = node.get_script()
    return code.resource_path if code else ""

static func _xy(v: Vector2) -> Array:
    return [v.x, v.y]

static func _xyz(v: Vector3) -> Array:
    return [v.x, v.y, v.z]

static func _belongs(scene: Node, node: Node) -> bool:
    return node and (node == scene or scene.is_ancestor_of(node)) and node.get_viewport() == scene.get_viewport()

# Godot orders children as internal-front, public, internal-back. Calling
# get_index() on an internal child logs an engine error; use the full ordinal
# to test membership without enumerating even a very wide sibling list.
static func _internal_child(node: Node, parent: Node) -> bool:
    var count := parent.get_child_count()
    if count == parent.get_child_count(true):
        return false
    if count == 0:
        return true
    var offset := node.get_index(true) - parent.get_child(0).get_index(true)
    return offset < 0 or offset >= count

static func _public_control(scene: Node, gui: Control) -> Control:
    var target := gui
    var walk: Node = gui
    while walk != scene:
        var parent := walk.get_parent()
        if _internal_child(walk,parent):
            target = null
        if not target and parent is Control:
            target = parent
        walk = parent
    return target

static func _links(node: Node) -> Array:
    var links := []
    if node.get_script():
        for sig in node.get_script().get_script_signal_list():
            links.append(str(sig.name))
            if links.size() >= 8:
                return links
    for connection in node.get_incoming_connections():
        var source: Object = connection.signal.get_object()
        # Engine callbacks can have a debug-only label or no name in Web
        # exports. Show only connections to actual methods on this node.
        var method: StringName = connection.callable.get_method()
        if source is Node and source.is_inside_tree() and not method.is_empty() and node.has_method(method):
            links.append("%s.%s → %s" % [_path(source),connection.signal.get_name(),method])
        if links.size() >= 8:
            break
    return links

static func describe(scene: Node, node: Node) -> Dictionary:
    var origin := node
    while origin != scene and origin.scene_file_path.is_empty():
        origin = origin.get_parent()
    # An ownerless procedural child has a runtime path, not a verified source
    # in its nearest packed scene. Keep its context but don't invent a file.
    var temporary := origin.scene_file_path.is_empty() or (node != origin and node.owner == null)
    var info := {
        # Godot IDs can exceed the safe integer range of a JS Number.
        "instance": str(node.get_instance_id()), "name": str(node.name), "type": node.get_class(),
        "path": _path(node), "parent": _path(node.get_parent()) if node != scene else "",
        "owner": _path(node.owner), "scene": "" if temporary else origin.scene_file_path, "runtimeOnly": temporary,
        "instance_root": _path(origin), "within_scene": str(origin.get_path_to(node)),
        "script": _script(node), "controller": _script(origin) if _script(origin) else _script(scene),
        "links": _links(node)
    }
    if node is CanvasItem or node is Node3D:
        info["visible"] = node.is_visible_in_tree()
    if node is Control:
        info["layer"] = "ui"
        info["size"] = _xy(node.size)
        var tr: Transform2D = node.get_global_transform_with_canvas()
        var size: Vector2 = node.size
        info["canvas_quad"] = [_xy(tr.origin), _xy(tr * Vector2(size.x,0)), _xy(tr * size), _xy(tr * Vector2(0,size.y))]
    elif node is Node2D:
        info["layer"] = "2d"
        info["local"] = _xy(node.position)
        info["world"] = _xy(node.global_position)
    elif node is Node3D:
        info["layer"] = "3d"
        info["local"] = _xyz(node.position)
        info["world"] = _xyz(node.global_position)
    else:
        info["layer"] = "other"
    return info

static func snapshot(scene: Node, run_id: String) -> Dictionary:
    if run_id.is_empty() or not is_instance_valid(scene) or not scene.is_inside_tree():
        return {"error": "no_active_scene"}
    var pending: Array[Node] = [scene]
    var nodes := []
    while not pending.is_empty() and nodes.size() < NODE_LIMIT:
        var node: Node = pending.pop_back()
        nodes.append(describe(scene,node))
        var children := node.get_children()
        children.reverse()
        for child in children:
            pending.append(child)
    return {"run":run_id,"root":_path(scene),"scene":scene.scene_file_path,
            "frame":Engine.get_process_frames(),"nodes":nodes,"truncated":not pending.is_empty()}

# Request from a physics tick following the viewport pointer event. GUI hit
# testing stays in Godot, which knows clipping, z order and mouse_filter.
static func pick(scene: Node, point: Vector2, inspection_camera: Camera3D = null) -> Dictionary:
    if not is_instance_valid(scene) or not scene.is_inside_tree():
        return {"status":"no_scene"}
    var view := scene.get_viewport()
    if not view.get_visible_rect().has_point(point):
        return {"status":"outside"}
    var gui := view.gui_get_hovered_control()
    if gui and _belongs(scene,gui) and gui.is_visible_in_tree():
        var tr := gui.get_global_transform_with_canvas()
        if tr.determinant()!=0 and Rect2(Vector2.ZERO,gui.size).has_point(tr.affine_inverse()*point):
            # For example, SpinBox hit-tests its internal line editor.
            var target := _public_control(scene,gui)
            if not target:
                return {"status":"empty"}
            return {"status":"hit","layer":"ui","node":describe(scene,target)}
        return {"status":"stale_pointer"}
    if gui:
        return {"status":"foreign_ui"}
    var q := PhysicsPointQueryParameters2D.new()
    q.position = view.get_canvas_transform().affine_inverse() * point
    q.collide_with_areas = true
    var hits := view.world_2d.direct_space_state.intersect_point(q, 33)
    var targets := {}
    for h in hits:
        var body := h.collider as CollisionObject2D
        if _belongs(scene,body) and body.is_visible_in_tree():
            targets[str(body.get_instance_id())] = body
    # Physics result order is not draw order. Avoid an arbitrary quote.
    if targets.size()>1 or hits.size()==33:
        return {"status":"ambiguous_2d"}
    if targets.size()==1:
        return {"status":"hit","layer":"2d","node":describe(scene,targets.values()[0])}
    var camera := view.get_camera_3d()
    if camera and (_belongs(scene,camera) or camera == inspection_camera):
        var start := camera.project_ray_origin(point)
        var ray := PhysicsRayQueryParameters3D.create(start,start+camera.project_ray_normal(point)*camera.far)
        ray.collide_with_areas = true
        var hit := camera.get_world_3d().direct_space_state.intersect_ray(ray)
        if not hit.is_empty():
            var body := hit.collider as CollisionObject3D
            if _belongs(scene,body) and body.is_visible_in_tree():
                return {"status":"hit","layer":"3d","node":describe(scene,body)}
    return {"status":"empty"}
