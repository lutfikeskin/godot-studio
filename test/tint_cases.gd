# Synthetic in-memory fixtures only. Check resource identity, not rendered pixels.
extends SceneTree

const Tint = preload("res://__studio/tint_value.gd")
const AUTHORED := Color(0.98,0.56,0.26,0.6123)
const HEX := "#26Bd7F"
const RESULT := Color(Color("26bd7f"),AUTHORED.a)
var failed := false

class CustomSprite extends Sprite2D:
    pass

class CustomBox extends BoxMesh:
    pass

class CustomMaterial extends StandardMaterial3D:
    @export var extra: int:
        get:
            push_error("Inspected a script property")
            return 0

class CustomTexture extends ImageTexture:
    # A dynamically dispatched guard would call this instead of Object's getter.
    @warning_ignore("native_method_override")
    func get_script() -> Variant:
        push_error("Called a texture script")
        return null

class CustomCanvasMaterial extends CanvasItemMaterial:
    @warning_ignore("native_method_override")
    func get_script() -> Variant:
        push_error("Called a canvas script")
        return null

func _initialize() -> void:
    call_deferred("verify")

func check(ok: bool, message: String) -> void:
    if not ok:
        failed = true
        push_error(message)

func canvas() -> void:
    var group := Node2D.new()
    root.add_child(group)
    group.modulate = Color.BEIGE
    for item in [Polygon2D.new(),Sprite2D.new(),AnimatedSprite2D.new(),Line2D.new()]:
        group.add_child(item)
        item.self_modulate = AUTHORED
        item.modulate = Color.PLUM
        var child := Polygon2D.new()
        item.add_child(child)
        var before := Tint.capture(item)
        check(before.get("kind")=="self" and before.get("color")==AUTHORED,"Missing local tint")
        for bad in ["","#123","26bd7f","#26bd7f77"," #26bd7f","#26bd7f\n","#gg0000","magenta"]:
            check(Tint.change(item,before,bad).is_empty() and item.self_modulate==AUTHORED,"Accepted invalid input: "+bad)
        check(Tint.change(item,before,"#"+AUTHORED.to_html(false))==before and item.self_modulate==AUTHORED,"No-op quantized RGB")
        var after := Tint.change(item,before,HEX)
        check(after==Tint.capture(item) and item.self_modulate==RESULT,"Wrong self tint or alpha")
        check(item.modulate==Color.PLUM and child.self_modulate==Color.WHITE and group.modulate==Color.BEIGE,"Changed inherited modulation")
        item.modulate = Color.YELLOW
        check(Tint.restore(item,after,before) and item.self_modulate==AUTHORED and item.modulate==Color.YELLOW,"Self undo")
        check(Tint.restore(item,before,after) and item.self_modulate==RESULT,"Self redo")
        child.self_modulate = RESULT
        check(not Tint.restore(child,after,before) and child.self_modulate==RESULT,"History followed another node")
        item.self_modulate.a = 0.1
        check(Tint.change(item,after,HEX).is_empty() and not Tint.restore(item,after,before),"Ignored changed alpha")
    for item in [Control.new(),Node2D.new(),Area2D.new(),CustomSprite.new()]:
        group.add_child(item)
        check(Tint.capture(item).is_empty(),"Unsupported 2D node")
    var sprite := Sprite2D.new()
    check(Tint.capture(sprite).is_empty(),"Detached sprite")
    group.add_child(sprite)
    sprite.material = ShaderMaterial.new()
    check(Tint.capture(sprite).is_empty(),"Canvas shader")
    sprite.material = CustomCanvasMaterial.new()
    check(Tint.capture(sprite).is_empty(),"Scripted canvas material")
    sprite.material = null
    sprite.self_modulate.r = 1.5
    check(Tint.capture(sprite).is_empty(),"HDR tint")
    sprite.self_modulate = Color.WHITE
    sprite.queue_free()
    check(Tint.capture(sprite).is_empty(),"Queued sprite")
    group.free()

func instance(mesh: Mesh) -> MeshInstance3D:
    var node := MeshInstance3D.new()
    node.mesh = mesh
    root.add_child(node)
    return node

func shared() -> void:
    var texture := ImageTexture.create_from_image(Image.create(2,2,false,Image.FORMAT_RGBA8))
    var source := StandardMaterial3D.new()
    source.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
    source.roughness = 0.84 # Hidden in this mode; still part of the material.
    source.albedo_color = AUTHORED
    source.albedo_texture = texture
    source.emission_texture = texture
    var cube := BoxMesh.new()
    cube.material = source
    var first := instance(cube)
    var peer := instance(cube)
    var before := Tint.capture(first)
    check(before.get("kind")=="surface" and before.get("color")==AUTHORED and Tint.capture(first)==before,"Unstable surface record")
    check(Tint.change(first,before,"#"+AUTHORED.to_html(false))==before and not first.get_surface_override_material(0),"No-op installed an override")
    var after := Tint.change(first,before,HEX)
    var copy := first.get_active_material(0) as StandardMaterial3D
    check(copy!=source and first.get_surface_override_material(0)==copy and copy.albedo_color==RESULT,"Wrong surface tint or alpha")
    check(copy.albedo_texture==texture and copy.emission_texture==texture and copy.roughness==source.roughness,"Lost native fields or texture identity")
    check(peer.get_active_material(0)==source and source.albedo_color==AUTHORED and cube.material==source,"Edited the shared source")
    check(Tint.restore(first,after,before) and first.get_active_material(0)==source and not first.get_surface_override_material(0),"Missing override not restored")
    check(Tint.restore(first,before,after) and first.get_active_material(0)==copy,"Redo didn't restore the private copy")
    # A script could have shared the first override during Play. Copy again.
    peer.set_surface_override_material(0,copy)
    var second := Tint.change(first,after,"#00ff00")
    check(first.get_active_material(0)!=copy and peer.get_active_material(0)==copy and copy.albedo_color==RESULT,"Reused a private material")
    check(Tint.restore(first,second,after) and Tint.restore(first,after,before),"Chained undo")
    check(Tint.restore(first,before,after) and Tint.restore(first,after,second),"Chained redo")
    first.free()
    peer.free()

func previous_override(wide: bool) -> void:
    var mesh := CylinderMesh.new()
    var source := StandardMaterial3D.new()
    mesh.material = source
    var node := instance(mesh)
    var previous := StandardMaterial3D.new()
    previous.albedo_color = AUTHORED
    if wide:
        node.material_override = previous
    else:
        node.set_surface_override_material(0,previous)
    var before := Tint.capture(node)
    var after := Tint.change(node,before,HEX)
    var copy := node.get_active_material(0) as StandardMaterial3D
    check(copy!=previous and copy.albedo_color==RESULT and previous.albedo_color==AUTHORED,"Did not copy the active override")
    check((node.material_override==copy)==wide and (node.get_surface_override_material(0)==copy)!=wide,"Wrong override slot")
    previous.uv1_offset = Vector3.ONE
    check(not Tint.restore(node,after,before) and node.get_active_material(0)==copy,"Installed an independently edited undo target")
    previous.uv1_offset = Vector3.ZERO
    check(Tint.restore(node,after,before) and node.get_active_material(0)==previous,"Lost previous override")
    copy.albedo_texture = PlaceholderTexture2D.new()
    check(not Tint.restore(node,before,after) and node.get_active_material(0)==previous,"Installed an independently edited redo target")
    copy.albedo_texture = null
    check(Tint.restore(node,before,after) and node.get_active_material(0)==copy,"Failed to redo over a prior override")
    check(mesh.material==source and source.albedo_color==Color.WHITE,"Replaced underlying material")
    node.free()

func conflicts() -> void:
    var mesh := BoxMesh.new()
    var source := StandardMaterial3D.new()
    mesh.material = source
    var node := instance(mesh)
    var before := Tint.capture(node)
    node.material_override = source
    check(Tint.change(node,before,HEX).is_empty(),"Ignored new instance override with the same material")
    node.material_override = null
    node.set_surface_override_material(0,source)
    check(Tint.change(node,before,HEX).is_empty(),"Ignored new surface override with the same material")
    node.set_surface_override_material(0,null)
    source.roughness = 0.25
    check(Tint.change(node,before,HEX).is_empty() and node.get_active_material(0)==source,"Stale non-RGB edit")
    source.roughness = 1.0
    var after := Tint.change(node,before,HEX)
    var copy := node.get_active_material(0) as StandardMaterial3D
    var malformed := before.duplicate()
    malformed.override = "other"
    check(not Tint.restore(node,after,malformed) and node.get_active_material(0)==copy,"Installed malformed destination")
    copy.albedo_color.g = 0.5
    check(not Tint.restore(node,after,before) and node.get_active_material(0)==copy,"Overwrote active material RGB")
    copy.albedo_color = Color(HEX)
    copy.metallic = 0.25
    check(not Tint.restore(node,after,before) and copy.metallic==0.25,"Overwrote active material properties")
    copy.metallic = 0.0
    source.emission_enabled = true
    check(not Tint.restore(node,after,before) and node.get_active_material(0)==copy,"Revealed an independently edited base")
    source.emission_enabled = false
    mesh.material = StandardMaterial3D.new()
    check(not Tint.restore(node,after,before),"Ignored replacement base")
    mesh.material = source
    var other := StandardMaterial3D.new()
    other.albedo_color = copy.albedo_color
    node.set_surface_override_material(0,other)
    check(not Tint.restore(node,after,before) and node.get_active_material(0)==other,"Ignored same-color replacement override")
    node.set_surface_override_material(0,null)
    check(not Tint.restore(node,after,before),"Ignored removed override")
    var replacement := BoxMesh.new()
    replacement.material = source
    node.mesh = replacement
    check(not Tint.restore(node,before,after) and Tint.change(node,before,HEX).is_empty(),"Accepted a replacement mesh")
    node.free()

func exclusions() -> void:
    var node := instance(null)
    check(Tint.capture(node).is_empty(),"Missing mesh")
    var custom := CustomBox.new()
    custom.material = StandardMaterial3D.new()
    node.mesh = custom
    check(Tint.capture(node).is_empty(),"Scripted mesh")
    var box := BoxMesh.new()
    node.mesh = box
    for bad in [null,ShaderMaterial.new(),ORMMaterial3D.new(),CustomMaterial.new()]:
        box.material = bad
        check(Tint.capture(node).is_empty(),"Absent or unsupported material")
    var plain := StandardMaterial3D.new()
    box.material = plain
    plain.resource_local_to_scene = true
    check(Tint.capture(node).is_empty(),"Material bound to its scene")
    plain.resource_local_to_scene = false
    plain.set_meta("custom",42)
    check(Tint.capture(node).is_empty(),"Material metadata")
    plain.remove_meta("custom")
    plain.next_pass = StandardMaterial3D.new()
    check(Tint.capture(node).is_empty(),"Extra material pass")
    plain.next_pass = null
    for texture in [CustomTexture.new(),AtlasTexture.new()]:
        plain.albedo_texture = texture
        check(Tint.capture(node).is_empty(),"Custom or nested texture")
    plain.albedo_texture = null
    node.material_overlay = plain
    check(Tint.capture(node).is_empty(),"Material overlay")
    node.material_overlay = null
    node.material_override = plain
    node.set_surface_override_material(0,plain)
    check(Tint.capture(node).is_empty(),"Conflicting overrides")
    node.material_override = null
    node.set_surface_override_material(0,null)
    var triangles := ArrayMesh.new()
    var arrays := []
    arrays.resize(Mesh.ARRAY_MAX)
    arrays[Mesh.ARRAY_VERTEX] = PackedVector3Array([Vector3.ZERO,Vector3.RIGHT,Vector3.UP])
    triangles.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,arrays)
    triangles.surface_set_material(0,plain)
    node.mesh = triangles
    check(Tint.capture(node).is_empty(),"Mutable ArrayMesh surface has no stable identity")
    triangles.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,arrays)
    check(Tint.capture(node).is_empty(),"Multiple surfaces")
    node.free()

func verify() -> void:
    var dependency: Script = Tint
    if not dependency.can_instantiate():
        quit(1)
        return
    canvas()
    shared()
    previous_override(false)
    previous_override(true)
    conflicts()
    exclusions()
    if not failed:
        print("TINT_OK")
    quit(1 if failed else 0)
