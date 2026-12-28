# One selection at a time. The browser receives plain fields and per-group
# stamps, never engine objects or the private snapshots we use for history.
extends RefCounted

const Tint = preload("res://__studio/tint_value.gd")
const LOW := 0.01
const HIGH := 100.0
const GROUPS := ["pose","visibility","tint"]

var _serial := 0
var _selection := {}
var _records := {}
var _stamps := {}

func clear() -> void:
    _selection.clear()
    _records.clear()
    _stamps.clear()
    # Never reuse an old stamp, including across Play and a scene reset.

static func _key(node: Node) -> Dictionary:
    return {"id":node.get_instance_id(),"path":node.get_path(),"parent":node.get_parent().get_instance_id()}

static func _pose(node: Node) -> Dictionary:
    # Axis fields cannot represent reflected or sheared transforms faithfully.
    # Reject these poses instead of silently orthogonalizing or flipping them.
    var basis: Variant
    if node is Node2D:
        if node.scale.x<=0 or node.scale.y<=0:
            return {}
        basis = node.transform
        basis.origin = Vector2.ZERO
    else:
        basis = node.basis
    if not _valid_basis(basis):
        return {}
    if node is Node2D:
        return {"basis":basis}
    return {"basis":basis,"order":node.rotation_order}

static func _valid_basis(basis: Variant) -> bool:
    if not basis.is_finite() or basis.determinant()<=0.0:
        return false
    var size := 2 if basis is Transform2D else 3
    for i in size:
        var length: float = basis[i].length()
        # Allow for real_t precision at the editable interval boundaries.
        if length<LOW*0.999999 or length>HIGH*1.000001:
            return false
        for j in i:
            if absf(basis[i].normalized().dot(basis[j].normalized()))>0.000001:
                return false
    return true

static func _read(node: Node, group: String) -> Dictionary:
    match group:
        "pose":
            return _pose(node)
        "visibility":
            return {"visible":node.visible}
        "tint":
            return Tint.capture(node)
    return {}

static func _degrees(angle: float) -> float:
    var degrees := rad_to_deg(angle)
    return degrees if absf(degrees)<=360 else wrapf(degrees,-180.0,180.0)

static func _angle(pose: Dictionary) -> Variant:
    var basis: Variant = pose.basis
    if basis is Transform2D:
        return basis.get_rotation()
    return basis.orthonormalized().get_euler(pose.order)

static func _fields(node: Node, group: String, record: Dictionary, stamp: int) -> Dictionary:
    if group=="visibility":
        return {"stamp":stamp,"visible":record.visible,"effective":node.is_visible_in_tree()}
    if group=="tint":
        return {"stamp":stamp,"kind":record.kind,"hex":"#"+record.color.to_html(false)}
    var rotation := []
    var scale := []
    var angle: Variant = _angle(record)
    if node is Node2D:
        rotation.append(_degrees(angle))
    else:
        rotation = [_degrees(angle.x),_degrees(angle.y),_degrees(angle.z)]
    for i in (2 if node is Node2D else 3):
        scale.append(clampf(record.basis[i].length(),LOW,HIGH))
    return {"stamp":stamp,"rotation":rotation,"scale":scale}

func inspect(node: Node) -> Dictionary:
    var key := _key(node)
    if _selection!=key:
        clear()
        _selection = key
    var fields := {}
    for group in GROUPS:
        var value := _read(node,group)
        if value.is_empty():
            _records.erase(group)
            _stamps.erase(group)
            continue
        if _records.get(group)!=value:
            _serial += 1
            _stamps[group] = _serial
            _records[group] = value
        fields[group] = _fields(node,group,value,_stamps[group])
    return fields

static func _number(value: Variant) -> bool:
    return typeof(value) in [TYPE_INT,TYPE_FLOAT] and is_finite(value)

static func _target_pose(record: Dictionary, field: String, index: int, value: float) -> Dictionary:
    var basis: Variant = record.basis
    var flat := basis is Transform2D
    if field=="scale":
        if value<LOW or value>HIGH or index>=(2 if flat else 3):
            return {}
        # Compare only the requested scalar at engine precision. A matrix
        # epsilon would also swallow real edits on a small object.
        if Vector2(value,0).x==basis[index].length():
            return record
        basis[index] = basis[index].normalized()*value
    else:
        if absf(value)>360.0 or (flat and index!=0):
            return {}
        var angle: Variant = _angle(record)
        var current: float = angle if flat else angle[index]
        if Vector2(_degrees(current),0).x==Vector2(value,0).x or fmod(_degrees(current)-value,360.0)==0.0:
            return record
        # Roundoff at the two boundaries must not progressively put the
        # object outside its own editable range during repeated turns.
        var scale: Variant = basis.get_scale().clampf(LOW,HIGH)
        if flat:
            basis = Transform2D(deg_to_rad(value),scale,0,Vector2.ZERO)
        else:
            angle[index] = deg_to_rad(value)
            basis = Basis.from_euler(angle,record.order)*Basis.from_scale(scale)
    if not _valid_basis(basis):
        return {}
    if record.basis==basis:
        return record
    var result := record.duplicate()
    result.basis = basis
    return result

static func _apply(node: Node, group: String, before: Dictionary, after: Dictionary) -> bool:
    if group=="tint":
        return Tint.restore(node,before,after)
    if group=="visibility":
        node.visible = after.visible
    elif node is Node2D:
        # Restore just the basis. A separate position edit is not ours to undo.
        var transform: Transform2D = after.basis
        transform.origin = node.position
        var view := node.get_viewport()
        var camera := view.get_camera_2d()
        var follow := camera!=null and (camera==node or node.is_ancestor_of(camera))
        var canvas := view.canvas_transform
        node.transform = transform
        if follow and is_instance_valid(camera) and camera.is_inside_tree() and camera.get_viewport()==view:
            camera.force_update_transform()
            if is_instance_valid(view):
                view.canvas_transform = canvas
    else:
        node.basis = after.basis
    # A transform or visibility notification may have changed the scene.
    return is_instance_valid(node) and node.is_inside_tree() and not node.is_queued_for_deletion() and _read(node,group)==after

# A successful no-op is not a new history item. A refusal is an empty result.
func change(node: Node, msg: Dictionary) -> Dictionary:
    var field = msg.get("field")
    var index = msg.get("index")
    var stamp = msg.get("stamp")
    if not _number(index) or index<0 or index>2 or index!=floor(index) or not _number(stamp):
        return {}
    if field not in ["rotation","scale","visible","tint"] or _selection!=_key(node):
        return {}
    var group := "pose" if field in ["rotation","scale"] else ("visibility" if field=="visible" else "tint")
    if _stamps.get(group)!=stamp or (group!="pose" and index!=0):
        return {}
    var before: Dictionary = _records[group]
    if _read(node,group)!=before:
        return {}
    var value = msg.get("value")
    var after := {}
    match group:
        "pose":
            if _number(value):
                after = _target_pose(before,field,index,value)
        "visibility":
            if value is bool:
                after = {"visible":value}
        "tint":
            if value is String and value.length()==7 and value.begins_with("#"):
                after = Tint.change(node,before,value)
    if after.is_empty():
        return {}
    if before==after:
        return {"unchanged":true}
    if group!="tint" and not _apply(node,group,before,after):
        return {}
    return {"group":group,"before":before,"after":after}

static func history(node: Node, receipt: Dictionary, redo: bool) -> bool:
    var before: Dictionary = receipt.before if redo else receipt.after
    var after: Dictionary = receipt.after if redo else receipt.before
    return _read(node,receipt.group)==before and _apply(node,receipt.group,before,after)
