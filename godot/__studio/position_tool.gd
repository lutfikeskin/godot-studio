# Shared by the transient lens and Relay Point. The selected instance is
# resolved by the caller, never from an arbitrary path supplied by the page.
extends RefCounted

const Gizmo = preload("res://__studio/move_gizmo.gd")
const Properties = preload("res://__studio/property_values.gd")
const ChangeBook = preload("res://__studio/change_book.gd")
const MAX_EDITS := 30
const THRESHOLD := 3.0

signal dragging(active: bool)

var enabled := true
var limit := 1000000.0
var edits: Array[Dictionary] = []
var future: Array[Dictionary] = []
var status := ""
var _properties := Properties.new()
var _book := ChangeBook.new()
var _drag := {}
var _hover := -1
var _hover_id := 0

func active() -> bool:
    return not _drag.is_empty()

func reset() -> void:
    cancel()
    _properties.clear()
    _book.clear()
    edits.clear()
    future.clear()
    status = ""
    _hover = -1

func draw(marker: Node2D, node: Node, eye: Camera3D, movable: bool) -> void:
    var handle: int = _drag.handle if active() else -1
    var hover := _hover if _hover_id==node.get_instance_id() else -1
    Gizmo.draw(marker,node,eye,handle,hover,enabled and movable and editable(node))

static func editable(node: Node) -> bool:
    if not is_instance_valid(node) or not node.is_inside_tree() or node.is_queued_for_deletion():
        return false
    # Animatable bodies buffer writes until physics resumes. Even a
    # canceled preview could otherwise teleport the body when Play starts.
    if (node is AnimatableBody2D or node is AnimatableBody3D) and node.sync_to_physics:
        return false
    if node is Node2D:
        if not node.global_position.is_finite():
            return false
        var parent := node.get_parent() as CanvasItem
        return node.top_level or not parent or parent.get_global_transform().determinant()!=0.0
    if node is Node3D:
        if not node.global_position.is_finite():
            return false
        var parent := node.get_parent() as Node3D
        return node.top_level or not parent or parent.global_basis.determinant()!=0.0
    return false

static func _identity(node: Node) -> Dictionary:
    var space: Variant = _space(node)
    return {"id":node.get_instance_id(),"path":node.get_path(),"parent":node.get_parent().get_instance_id(),
        "before":node.global_position,"local_before":node.position,"space":space,"axes":[],"scope":ChangeBook.scope(node,space)}

# Keep the local position for exact restoration. Round-tripping a global
# transform through a scaled/rotated parent can even change a 3D basis.
static func _space(node: Node) -> Variant:
    if node is Node2D:
        # A Control is also a CanvasItem. Use its typed native getter, not
        # Node2D's property or a dynamically dispatched script method.
        var item := node.get_parent() as CanvasItem
        return item.get_global_transform() if item and not node.top_level else Transform2D.IDENTITY
    var parent := node.get_parent() as Node3D
    return parent.global_transform if parent and not node.top_level else Transform3D.IDENTITY

static func _resolve(entry: Dictionary) -> Node:
    var node := instance_from_id(entry.id) as Node
    if not editable(node) or node.get_path()!=entry.path or node.get_parent().get_instance_id()!=entry.parent:
        return null
    return node

# An axis edit must not clobber a different coordinate updated during Play.
# A multi-axis drag is one indivisible history item.
static func _axes(before: Variant, after: Variant) -> Array[int]:
    var axes: Array[int] = []
    for i in (2 if before is Vector2 else 3):
        if before[i]!=after[i]:
            axes.append(i)
    return axes

func _remember(entry: Dictionary, node: Node) -> void:
    if entry.local_before==node.position or entry.axes.is_empty():
        return
    entry.after = node.global_position
    entry.local_after = node.position
    _push(entry,node)

# All temporary edits share the same chronology and redo branch.
func _push(entry: Dictionary, node: Node) -> void:
    _book.record_edit(node,entry,true)
    edits.append(entry)
    if edits.size()>MAX_EDITS:
        edits.pop_front()
    future.clear()

func inspect_values(node: Node) -> Dictionary:
    if not editable(node):
        _properties.clear()
        return {}
    return _properties.inspect(node)

func set_property_value(node: Node, msg: Dictionary) -> void:
    status = "conflict"
    if active() or not editable(node):
        return
    var entry := _identity(node)
    var receipt := _properties.change(node,msg)
    if receipt.is_empty():
        return
    if not _resolve(entry):
        status = "gone"
        return
    if not receipt.has("unchanged"):
        entry.property = receipt
        _push(entry,node)
    status = ""

func changes(root: Node) -> Dictionary:
    # Never invalidate a committed receipt against an in-flight preview.
    if not active():
        for record in _book.records:
            if ChangeBook.changed(record):
                var node := _resolve(record)
                _book.verify(record,root,node,_space(node) if node else null)
    return _book.snapshot()

func forget_changes(root: Node) -> void:
    _book.forget(root)

func revert(root: Node, key: int, stamp: int) -> Node:
    status = "conflict"
    if active():
        return null
    var record := _book.lookup(key,stamp)
    if record.is_empty():
        return null
    var node := _resolve(record)
    status = _book.verify(record,root,node,_space(node) if node else null)
    if status:
        return null
    # Apply the inverse as a single new edit, not a rewind of intervening
    # work. History owns its own receipt and can undo/redo this revert.
    var entry := _identity(node)
    entry.revert_root = root.get_instance_id()
    if record.group=="position":
        entry.axes = range(2 if node is Node2D else 3)
        var last := _assign(entry,record.before.world,record.before.local)
        if last:
            _remember(entry,last)
        return last
    entry.property = {"group":record.group,"before":record.after.duplicate(true),"after":record.before.duplicate(true)}
    if not Properties.history(node,entry.property,true):
        status = "conflict"
        return null
    if not _resolve(entry):
        status = "gone"
        return null
    _push(entry,node)
    return node

static func _translate(node: Node, local: Variant) -> void:
    if node is Node2D:
        # position= decomposes a Transform2D and recomposes the basis.
        # Even one ULP of angle drift invalidates the previous pose receipt.
        var exact: Transform2D = node.transform
        exact.origin = local
        node.transform = exact
    else:
        node.position = local

func _assign(entry: Dictionary, next: Variant, exact_local: Variant = null) -> Node:
    var node := _resolve(entry)
    if not node or not next.is_finite():
        status = "gone" if not node else "conflict"
        return null
    var local: Variant = exact_local
    if local==null:
        if node.global_position==next:
            return node
        local = _space(node).affine_inverse()*next
    if not local.is_finite():
        status = "conflict"
        return null
    var previous: Variant = node.global_position
    var space: Variant = _space(node)
    if node.position!=local:
        # Camera2D can follow an edited ancestor even when SceneTree is
        # paused. Flush that notification now and retain the Inspect view.
        var view := node.get_viewport()
        var camera := view.get_camera_2d() if node is Node2D else null
        var follow := camera!=null and (node==camera or node.is_ancestor_of(camera))
        var canvas := view.canvas_transform
        _translate(node,local)
        if follow and is_instance_valid(camera) and camera.is_inside_tree() and camera.get_viewport()==view:
            camera.force_update_transform()
            if is_instance_valid(view):
                view.canvas_transform = canvas
    # A notification during the setter can remove or reparent the node.
    node = _resolve(entry)
    if not node:
        status = "gone"
        return null
    # Transform notifications can synchronously move the node again. Do
    # not record another writer's changes as our own. Attempt one guarded
    # rollback of the coordinates still at the destination we requested.
    if node.position!=local or _space(node)!=space:
        status = "conflict"
        if _space(node)==space:
            var actual: Variant = node.global_position
            var expected: Variant = space*local
            var base: Variant = _drag.before if active() else previous
            for i in entry.axes:
                if actual[i]==expected[i]:
                    actual[i] = base[i]
            var back: Variant = space.affine_inverse()*actual
            if actual!=node.global_position and back.is_finite():
                _translate(node,back)
        return null
    return node

func set_axis(node: Node, axis: int, value: float, expected: float) -> void:
    status = ""
    if active() or not editable(node) or not is_finite(expected) or not is_finite(value) or axis<0 or axis> (1 if node is Node2D else 2):
        status = "conflict"
        return
    var before: Variant = node.global_position
    # JSON numbers are doubles but Godot coordinates are real_t.
    if before[axis]!=Vector2(expected,0).x:
        status = "conflict"
        return
    var next: Variant = before
    next[axis] = clampf(value,-limit,limit)
    var entry := _identity(node)
    entry.axes = [axis]
    var last := _assign(entry,next)
    if last:
        _remember(entry,last)

func _transfer(entry: Dictionary, node: Node, redo: bool) -> void:
    _book.record_edit(node,entry,redo)
    if redo:
        edits.append(entry)
    else:
        future.append(entry)

func history(root: Node, redo: bool) -> Node:
    status = ""
    var stack := future if redo else edits
    if active() or stack.is_empty():
        return null
    var entry: Dictionary = stack.pop_back()
    var node := _resolve(entry)
    if not node or not is_instance_valid(root) or not (node==root or root.is_ancestor_of(node)) or node.get_viewport()!=root.get_viewport():
        status = "gone"
        return null
    if entry.has("revert_root") and (root.get_instance_id()!=entry.revert_root or entry.scope!=ChangeBook.scope(node,_space(node))):
        status = "conflict"
        return null
    if entry.has("property"):
        if not Properties.history(node,entry.property,redo):
            status = "conflict"
            return null
        if not _resolve(entry):
            status = "gone"
            return null
        _transfer(entry,node,redo)
        return node
    # Axis history may preserve coordinates independently moved in Play.
    # Its adjusted endpoints are not the original Visual Changes receipt.
    var replay: Dictionary = entry.get("replay",entry)
    var before: Variant = replay.before if redo else replay.after
    var after: Variant = replay.after if redo else replay.before
    var next: Variant = node.global_position
    for i in entry.axes:
        if next[i]!=before[i]:
            status = "conflict"
            return null
        next[i] = after[i]
    var previous: Variant = node.global_position
    var previous_local: Variant = node.position
    var space: Variant = _space(node)
    var local: Variant = null
    if previous==before and space==replay.space:
        # A tiny local update can disappear entirely in world-space float
        # rounding under a distant or very small parent.
        if previous_local!=(replay.local_before if redo else replay.local_after):
            status = "conflict"
            return null
        local = replay.local_after if redo else replay.local_before
    var last := _assign(entry,next,local)
    if last:
        # Record the coordinates Godot actually stored, including roundoff
        # in a rotated/scaled parent. Never broaden the guarded edit.
        entry.replay = {"before":previous if redo else last.global_position,"after":last.global_position if redo else previous,
            "space":space,"local_before":previous_local if redo else last.position,"local_after":last.position if redo else previous_local}
        _transfer(entry,last,redo)
    return last

func _end() -> void:
    _drag = {}
    _hover = -1
    dragging.emit(false)

func cancel() -> bool:
    _hover = -1
    if not active():
        return false
    status = ""
    var node := _resolve(_drag.entry)
    if not node:
        status = "gone"
    elif node.position==_drag.local_last:
        _assign(_drag.entry,_drag.before,_drag.entry.local_before)
    elif _space(node)!=_drag.entry.space or node.global_position==_drag.last:
        status = "conflict"
    else:
        # Restore only changes we still own. Never replay a stale pose over
        # a replacement node or an intervening always-processing script.
        var next: Variant = node.global_position
        for i in _drag.entry.axes:
            if next[i]==_drag.last[i]:
                next[i] = _drag.before[i]
            else:
                status = "conflict"
        _assign(_drag.entry,next)
    _end()
    return true

func _reject(reason: String) -> void:
    cancel()
    if not status:
        status = reason

func _view_matches(node: Node, eye: Camera3D) -> bool:
    var g: Dictionary = _drag.geometry
    if node is Node2D:
        return node.get_canvas_transform()==g.canvas
    return (is_instance_valid(eye) and eye.is_inside_tree() and not eye.is_queued_for_deletion()
        and eye.is_current() and eye.get_instance_id()==g.eye
        and eye.get_camera_transform()==g.camera and eye.get_camera_projection()==g.projection)

func _preview(node: Node, event: InputEventMouse, eye: Camera3D) -> void:
    if not editable(node) or _resolve(_drag.entry)!=node:
        _reject("gone")
        return
    if (node.position!=_drag.local_last or node.global_position!=_drag.last or _space(node)!=_drag.entry.space or not _view_matches(node,eye)
            or node.get_viewport().get_visible_rect()!=_drag.viewport or not node.is_visible_in_tree()):
        _reject("conflict")
        return
    var offset: Vector2 = event.position - _drag.start
    if not offset.is_finite() or not _drag.viewport.has_point(event.position):
        cancel()
        return
    if not _drag.moved and offset.length()<THRESHOLD:
        return
    _drag.moved = true
    var motion: Variant = Gizmo.delta(_drag.geometry,_drag.handle,offset)
    if motion==null or not motion.is_finite():
        _reject("conflict")
        return
    var next: Variant = _drag.before
    var step := 8.0 if node is Node2D else 0.5
    for i in (2 if node is Node2D else 3):
        var amount: float = motion[i]
        if event.shift_pressed:
            amount *= 0.1
        if event.ctrl_pressed or event.meta_pressed:
            amount = snappedf(amount,step)
        if amount!=0.0:
            next[i] = clampf(_drag.before[i]+amount,-limit,limit)
    if node is Node3D:
        # Snap and fine adjustments can cross a clipping plane even when
        # the unsnapped ray was legal. Check the actual destination too.
        var g: Dictionary = _drag.geometry
        var depth: float = g.depth - g.camera.basis.z.dot(next-_drag.before)
        if not is_finite(depth) or depth<g.near or depth>g.far:
            _reject("conflict")
            return
    var axes := _axes(_drag.before,next)
    if axes==_drag.entry.axes and next==_drag.requested:
        return
    _drag.entry.axes = axes
    var last := _assign(_drag.entry,next,_drag.entry.local_before if axes.is_empty() else null)
    if last:
        _drag.requested = next
        _drag.local_last = last.position
        _drag.last = last.global_position
    else:
        _end()

# Motion is previewed entirely in Godot. A single guarded receipt is issued
# on a real left release, never on a mouse move or synthetic blur.
func pointer(event: InputEvent, node: Node, eye: Camera3D) -> bool:
    status = ""
    if not (event is InputEventMouseButton or event is InputEventMouseMotion):
        return false
    if active():
        if event.is_canceled():
            cancel()
        elif event is InputEventMouseMotion:
            if event.button_mask!=MOUSE_BUTTON_MASK_LEFT:
                cancel()
            else:
                _preview(node,event,eye)
        elif event.button_index==MOUSE_BUTTON_LEFT and not event.pressed:
            _preview(node,event,eye)
            if active():
                _remember(_drag.entry,node)
                _end()
        elif event.pressed:
            cancel()
        return true
    _hover = -1
    if event.is_canceled() or not enabled or not editable(node):
        return false
    if event is InputEventMouseButton:
        if not event.pressed or event.button_index!=MOUSE_BUTTON_LEFT or (event.button_mask & ~MOUSE_BUTTON_MASK_LEFT):
            return false
    elif event.button_mask:
        return false
    var geometry := Gizmo.handles(node,eye)
    if geometry.is_empty():
        return false
    _hover = Gizmo.hit(geometry,event.position)
    _hover_id = node.get_instance_id()
    if _hover<0 or event is InputEventMouseMotion:
        return false
    _drag = {"handle":_hover,"geometry":geometry,"start":event.position,"entry":_identity(node),
        "before":node.global_position,"requested":node.global_position,"last":node.global_position,"local_last":node.position,
        "moved":false,"viewport":node.get_viewport().get_visible_rect()}
    dragging.emit(true)
    return true
