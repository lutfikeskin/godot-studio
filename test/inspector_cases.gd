# Smart Inspector feasibility, not a production editing API. All objects are
# synthetic. In particular, never try the shared material negative control
# on an actual game.
extends SceneTree

var failed := false

func check(ok: bool, description: String) -> void:
    if not ok:
        failed = true
        printerr("FAIL ",description)

func _initialize() -> void:
    call_deferred("verify")

func check_canvas() -> void:
    var parent := Node2D.new()
    var node := Node2D.new()
    root.add_child(parent)
    parent.add_child(node)
    parent.position = Vector2(50,100)
    parent.rotation_degrees = 34
    parent.scale = Vector2(1.5,2.5)
    node.position = Vector2(17,11)
    node.scale = Vector2(2.3,0.8)
    node.rotation_degrees = 23
    node.skew = 0.24
    var saved := node.transform
    var before := node.rotation_degrees
    var origin := node.global_position
    node.rotation_degrees += 15
    check(node.transform!=saved and node.global_position==origin,"2D rotation pivot")
    node.rotation_degrees = before
    # Roundoff depends on the platform. Do not require a particular error.
    print("2D inverse scalar exact: ",node.transform==saved)
    var edited_position := Vector2(21,73)
    node.position = edited_position
    saved.origin = node.position
    node.transform = saved
    check(node.transform==saved and node.position==edited_position,"exact local restore, independent position")
    parent.hide()
    check(node.visible and not node.is_visible_in_tree(),"hidden ancestor vs local visibility")
    parent.show()
    var tint := Color(0.15,0.74,0.5,0.68)
    node.self_modulate = tint
    check(node.self_modulate==tint and node.modulate==Color.WHITE,"2D self tint vs inherited modulation")
    parent.free()

func check_spatial() -> void:
    var parent := Node3D.new()
    var node := Node3D.new()
    root.add_child(parent)
    parent.add_child(node)
    parent.rotation_degrees = Vector3(14,-12,16)
    parent.scale = Vector3(0.023,1.1,0.1)
    node.position = Vector3(11,22,7.3)
    node.rotation_degrees = Vector3(13,27,58)
    node.scale = Vector3(2.4,0.4,5.8)
    var saved := node.basis
    var angle := node.rotation_degrees
    var dimensions := node.scale
    var center := node.global_position
    node.rotation_degrees.x += 25
    check(node.basis!=saved and node.global_position==center,"3D rotation pivot")
    node.rotation_degrees = angle
    print("3D inverse scalar exact: ",node.basis==saved)
    node.basis = saved
    check(node.basis==saved and node.global_position==center,"3D basis restore")
    node.scale.y = 2.2
    check(node.basis!=saved and node.global_position==center,"3D scale pivot")
    node.scale = dimensions
    print("3D inverse scale exact: ",node.basis==saved)
    var offset := Vector3(18,15,2)
    node.position = offset
    node.basis = saved
    check(node.basis==saved and node.position==offset,"3D local restore, independent position")

    # Reject poses that an ordinary rotation / scale field cannot represent.
    node.basis = Basis(Vector3(1,0,0),Vector3(0.51,1,0),Vector3(0,0,1))
    check(not is_zero_approx(node.basis.x.normalized().dot(node.basis.y.normalized())),"sheared columns")
    node.rotation_degrees.x += 25
    check(is_zero_approx(node.basis.x.normalized().dot(node.basis.y.normalized())),"Euler setter removed shear")
    node.basis = Basis.from_scale(Vector3(-1,1,1))
    check(node.basis.determinant()<0.0,"mirrored basis")
    print("Mirrored X decomposed as: ",node.scale," / ",node.rotation_degrees)
    parent.free()

func check_materials() -> void:
    var mesh := MeshInstance3D.new()
    var peer := MeshInstance3D.new()
    root.add_child(mesh)
    root.add_child(peer)
    var cube := BoxMesh.new()
    var source := StandardMaterial3D.new()
    source.albedo_color = Color("cd96a7")
    cube.material = source
    mesh.mesh = cube
    peer.mesh = cube
    var before := source.albedo_color
    var tint := Color("26bd7f")
    mesh.get_active_material(0).albedo_color = tint
    check(peer.get_active_material(0).albedo_color==tint,"negative control: a direct write affected the peer")
    source.albedo_color = before

    var previous := mesh.get_surface_override_material(0)
    var copy := source.duplicate() as StandardMaterial3D
    copy.albedo_color = tint
    mesh.set_surface_override_material(0,copy)
    check(mesh.get_active_material(0)==copy and copy.albedo_color==tint,"local override")
    check(peer.get_active_material(0)==source and source.albedo_color==before,"preserve shared source")
    mesh.set_surface_override_material(0,previous)
    check(mesh.get_active_material(0)==source and mesh.get_surface_override_material(0)==null,"restore absent override")
    mesh.material_override = source
    mesh.set_surface_override_material(0,copy)
    check(mesh.get_active_material(0)==source,"instance-wide override takes precedence")
    mesh.free()
    peer.free()

func verify() -> void:
    check_canvas()
    check_spatial()
    check_materials()
    if not failed:
        print("INSPECTOR_OK")
    quit(1 if failed else 0)
