# A run-local net diff, independent of the rolling undo/redo stacks. Only
# the values dictionary is public, never an engine receipt or material.
extends RefCounted

const Properties = preload("res://__studio/property_values.gd")
const MAX_ROWS := 30
const MAX_SAFE := 9007199254740991

var records: Array[Dictionary] = []
var _overflow := false
var _serial := 0

func clear() -> void:
    # Keep the serial: delayed commands cannot match a later scene.
    records.clear()
    _overflow = false

func forget(root: Node) -> void:
    if not is_instance_valid(root):
        return
    for i in range(records.size()-1,-1,-1):
        var node := instance_from_id(records[i].id) as Node
        if node and (root==node or root.is_ancestor_of(node)):
            records.remove_at(i)

func _next() -> int:
    if _serial>=MAX_SAFE:
        _overflow = true
        return 0 # Fail closed instead of rounding or recycling a stamp.
    _serial += 1
    return _serial

static func scope(node: Node, space: Variant) -> Dictionary:
    var scene := node.get_tree().current_scene
    return {"scene":scene.get_instance_id() if scene else 0,"view":node.get_viewport().get_instance_id(),
        "space":space,"top":node.top_level}

static func _value(node: Node, group: String, state: Dictionary) -> Variant:
    match group:
        "position":
            var v: Variant = state.world
            return [v.x,v.y] if v is Vector2 else [v.x,v.y,v.z]
        "pose":
            var fields := Properties._fields(node,group,state,0)
            return {"rotation":fields.rotation,"scale":fields.scale}
        "visibility":
            return state.visible
        "tint":
            return "#"+state.color.to_html(false)
    return null

func _find(id: int, group: String) -> Dictionary:
    for record in records:
        if record.id==id and record.group==group:
            return record
    return {}

func record_edit(node: Node, entry: Dictionary, forward: bool) -> void:
    var receipt: Dictionary = entry.get("property",{})
    var group: String = receipt.get("group","position")
    var record := _find(entry.id,group)
    if record.is_empty() and (_overflow or records.size()>=MAX_ROWS):
        # Once a baseline is omitted, never enroll a later edit to it as
        # the first. Reserve the known slots even if undone, for redo.
        _overflow = true
        return
    if record.is_empty() and not forward and entry.has("cleared_change"):
        # A later parent-space edit can zero the local delta. Undo must
        # recover the original basis, not start a new diff in that later space.
        record = entry.cleared_change.duplicate(true)
        record.values.stamp = _next()
        records.append(record)
        return
    if group=="position":
        receipt = {"before":{"world":entry.before,"local":entry.local_before},
            "after":{"world":entry.after,"local":entry.local_after}}
    var start: Dictionary = receipt.before if forward else receipt.after
    var end: Dictionary = receipt.after if forward else receipt.before
    if record.is_empty():
        var field := group
        if group=="visibility":
            field = "visible"
        elif group=="tint":
            field = start.kind
        var values := {"key":_next(),"id":str(entry.id),"path":str(entry.path),"field":field,
            "before":_value(node,group,start),"stale":false}
        record = {"id":entry.id,"path":entry.path,"parent":entry.parent,"scope":entry.scope.duplicate(),
            "root":entry.scope.scene,"group":group,"before":start.duplicate(true),"broken":false,"values":values}
        records.append(record)
    else:
        # A parent can move between two child edits. Compare their local
        # endpoints in one basis, not two unrelated world spaces. The row
        # remains stale until that original space is restored and verified.
        var basis: Dictionary = entry.scope.duplicate()
        basis.space = record.scope.space
        if group=="position" and entry.scope.space!=basis.space:
            start = {"local":start.local,"world":basis.space*start.local}
            end = {"local":end.local,"world":basis.space*end.local}
        if not forward and entry.has("interrupted") and record.after==start and record.values.key==entry.interrupted.key:
            # Undo only this discontinuity. An intervening script write is
            # still not ours: verify() must match the prior endpoint anew.
            end = entry.interrupted.after
            record.broken = entry.interrupted.broken
        elif record.path!=entry.path or record.parent!=entry.parent or record.scope!=basis or record.after!=start:
            if forward:
                entry.interrupted = {"after":record.after,"broken":record.broken,"key":record.values.key}
            record.broken = true
    # A broken chain that happens to reach the original value must stay
    # guarded: undoing that action could expose another writer's values.
    if not record.broken and not _overflow and record.before==end:
        if forward and record.scope!=entry.scope:
            entry.cleared_change = record
        records.erase(record)
        return
    record.after = end.duplicate(true)
    record.values.after = _value(node,group,end)
    record.values.stale = record.broken
    record.values.stamp = _next()

static func _matches(record: Dictionary, node: Node) -> bool:
    if record.group=="position":
        return node.global_position==record.after.world and node.position==record.after.local
    if Properties._read(node,record.group)!=record.after:
        return false
    # A detached original override is not in the current tint capture. It
    # too must be safe to reinstall, even if the active copy is unchanged.
    if record.values.field=="surface" and record.before.override:
        return Properties.Tint._properties(record.before.override)==record.before.values
    return true

# The caller resolves the original instance, path and parent, never a node
# supplied by the page. Bind a root on first inspection in standalone trees
# that have no SceneTree.current_scene.
func verify(record: Dictionary, root: Node, node: Node, space: Variant) -> String:
    var reason := ""
    if (not node or not is_instance_valid(root) or not root.is_inside_tree() or root.is_queued_for_deletion()
            or (root!=node and not root.is_ancestor_of(node)) or root.get_viewport()!=node.get_viewport()
            or (record.root and record.root!=root.get_instance_id())):
        reason = "gone"
    else:
        record.root = root.get_instance_id()
        # Projecting two different local endpoints through a distant,
        # small parent may yield the same real_t. Keep the row visible
        # but never quote or revert an indistinguishable world-space diff.
        var rounded: bool = record.group=="position" and record.values.before==record.values.after
        if rounded or record.broken or record.scope!=scope(node,space) or not _matches(record,node):
            reason = "conflict"
    var stale := not reason.is_empty()
    if record.values.stale!=stale:
        record.values.stale = stale
        record.values.stamp = _next()
    return reason

# Equal displayed colors may still refer to different overrides. Retain
# their exact baseline privately for a subsequent edit, never quote a no-op.
static func changed(record: Dictionary) -> bool:
    if record.group=="position":
        return record.before.local!=record.after.local
    return record.values.before!=record.values.after

func lookup(key: int, stamp: int) -> Dictionary:
    for record in records:
        var values: Dictionary = record.values
        if values.key==key and values.stamp==stamp and not values.stale and changed(record):
            return record
    return {}

func snapshot() -> Dictionary:
    var rows := []
    for record in records:
        if changed(record):
            rows.append(record.values.duplicate(true))
    return {"rows":rows,"overflow":_overflow}
