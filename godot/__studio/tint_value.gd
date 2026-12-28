# Local history records only. Keep the exact material references, including a
# missing override, so undo never has to mutate a shared resource.
extends RefCounted

const DRAWINGS := [&"Polygon2D",&"Sprite2D",&"AnimatedSprite2D",&"Line2D"]
# An ArrayMesh can replace its surface in place without changing instance
# or material identity. Limit receipts to fixed single-surface primitives.
const MESHES := [&"BoxMesh",&"CapsuleMesh",&"CylinderMesh",&"PlaneMesh",
    &"PrismMesh",&"QuadMesh",&"SphereMesh",&"TorusMesh"]
const TEXTURES := [&"ImageTexture",&"CompressedTexture2D",&"PortableCompressedTexture2D",&"PlaceholderTexture2D"]

# Use the fixed engine schema, never a scene object's dynamic property list.
# Resource.duplicate() can copy metadata and drops some hidden values (e.g.
# roughness on an unshaded material). Guard and copy the same native fields.
static var _fields := _native_fields()

static func _native_fields() -> Array[StringName]:
    var names: Array[StringName] = []
    for field in ClassDB.class_get_property_list(&"StandardMaterial3D"):
        if not (field.usage & PROPERTY_USAGE_STORAGE) or field.name==&"next_pass":
            continue
        if field.type==TYPE_OBJECT:
            if field.class_name!=&"Texture2D":
                return []
        elif field.type not in [TYPE_BOOL,TYPE_INT,TYPE_FLOAT,TYPE_COLOR,TYPE_VECTOR3,TYPE_STRING]:
            return []
        names.append(field.name)
    names.make_read_only()
    return names

static func _properties(material: Material) -> Dictionary:
    if not material or material.get_script() or material.get_class()!=&"StandardMaterial3D":
        return {}
    # A fresh override cannot inherit an instantiated scene association.
    if material.resource_local_to_scene or material.get_local_scene()!=null:
        return {}
    var tint := (material as StandardMaterial3D).albedo_color
    if material.next_pass or not material.get_meta_list().is_empty() or tint!=tint.clamp():
        return {}
    var values := {}
    for field in _fields:
        var value: Variant = material.get(field)
        # Retain leaf textures by reference; never sample them. Use a typed
        # receiver: a Variant call could dispatch a script's own get_script().
        if value is Object:
            var texture := value as Texture2D
            if not texture or texture.get_script() or texture.get_class() not in TEXTURES:
                return {}
        if (value is float and not is_finite(value)) or (value is Vector3 and not value.is_finite()):
            return {}
        if value is Color and not Vector4(value.r,value.g,value.b,value.a).is_finite():
            return {}
        values[field] = value
    return values

static func capture(node: Node) -> Dictionary:
    if not is_instance_valid(node) or not node.is_inside_tree() or node.is_queued_for_deletion() or node.get_script():
        return {}
    var id := node.get_instance_id()
    if node.get_class() in DRAWINGS:
        var item := node as Node2D
        var material := item.material
        if item.use_parent_material or (material and (material.get_script() or material.get_class()!=&"CanvasItemMaterial")):
            return {}
        var color := item.self_modulate
        if color!=color.clamp():
            return {}
        return {"id":id,"kind":"self","color":color}
    var model := node as MeshInstance3D
    if not model or model.get_class()!=&"MeshInstance3D" or model.material_overlay:
        return {}
    var mesh := model.mesh
    if not mesh or mesh.get_script() or mesh.get_class() not in MESHES:
        return {}
    if mesh.get_surface_count()!=1 or model.get_surface_override_material_count()!=1:
        return {}
    var override := model.get_surface_override_material(0)
    var instance := model.material_override!=null
    if instance:
        if override:
            return {}
        override = model.material_override
    var base := mesh.surface_get_material(0)
    var values := _properties(override if override else base)
    if values.is_empty():
        return {}
    # Even while hidden by our override, the mesh material can be replaced or
    # edited in Play. Don't silently reveal a different material on undo.
    var original := values if base==override or not override else _properties(base)
    if base and original.is_empty():
        return {}
    return {"id":id,"kind":"surface","color":values.albedo_color,"mesh":mesh.get_instance_id(),
        "base":base,"original":original,"instance":instance,"override":override,"values":values}

static func _tinted(before: Dictionary, color: Color) -> Dictionary:
    var after := before.duplicate()
    after.color = color
    if before.kind=="surface":
        after.values = before.values.duplicate()
        after.values.albedo_color = color
    return after

static func _apply(node: Node, after: Dictionary) -> bool:
    if after.kind=="self":
        (node as CanvasItem).self_modulate = after.color
    else:
        # The detached destination may itself have changed since undo/redo.
        var target: Material = after.override if after.override else after.base
        if _properties(target)!=after.values:
            return false
        var model := node as MeshInstance3D
        if after.instance:
            model.material_override = after.override
        else:
            model.set_surface_override_material(0,after.override)
    return capture(node)==after

static func change(node: Node, expected: Dictionary, hex: String) -> Dictionary:
    if hex.length()!=7 or not hex.begins_with("#") or not Color.html_is_valid(hex):
        return {}
    var current := capture(node)
    if current.is_empty() or current!=expected:
        return {}
    # Don't quantize an authored float color if its displayed hex didn't change.
    if current.color.to_html(false)==hex.substr(1).to_lower():
        return current
    var after := _tinted(current,Color(Color.html(hex),current.color.a))
    if current.kind=="surface":
        var copy := StandardMaterial3D.new()
        for field in _fields:
            if copy.get(field)!=after.values[field]:
                copy.set(field,after.values[field])
        after.override = copy
    return after if _apply(node,after) else {}

static func restore(node: Node, expected: Dictionary, destination: Dictionary) -> bool:
    var current := capture(node)
    var color: Variant = destination.get("color")
    if current.is_empty() or current!=expected or not color is Color or color!=color.clamp() or color.a!=current.color.a:
        return false
    # Only RGB and the one active override slot may differ across a tint edit.
    var after := _tinted(current,color)
    if current.kind=="surface":
        var target: Variant = destination.get("override")
        # The native getter returns an Object even for a missing override.
        if typeof(target)!=TYPE_OBJECT or (current.instance and not target):
            return false
        after.override = target as Material
    return after==destination and _apply(node,after)
