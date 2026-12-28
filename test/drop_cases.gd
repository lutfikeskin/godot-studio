# Real Inspect commands and cameras, replacing only the browser transport.
extends SceneTree

class Lens extends "res://headless_lens.gd":
    var packets := []

    func emit(packet: Dictionary) -> void:
        packets.append(JSON.parse_string(JSON.stringify(packet,"",false)))

var lens: Lens
var failed := false

func _initialize() -> void:
    call_deferred("verify")

func check(ok: bool, detail: String) -> void:
    if not ok:
        failed = true
        push_error(detail)

func prepare(world: Node) -> void:
    root.add_child(world)
    current_scene = world
    lens = Lens.new()
    root.add_child(lens)
    lens.begin_scene(world,"test")

func finish() -> void:
    lens.restore()
    lens.free()
    current_scene.free()
    paused = false
    root.canvas_transform = Transform2D.IDENTITY
    root.global_canvas_transform = Transform2D.IDENTITY

func query(extra: Dictionary={}) -> Dictionary:
    var command := {"channel":"host.1","op":"place_point","run":lens.run,"rev":lens.outline.revision,"request":37,"u":0.5,"v":0.5}
    command.merge(extra,true)
    lens.packets.clear()
    lens.receive([JSON.stringify(command)])
    check(lens.packets.size()<=1,"placement sent multiple packets")
    return {} if lens.packets.is_empty() else lens.packets[0]

func expect(uv: Vector2, result: Dictionary, detail: String) -> void:
    var expected := {"type":"placement","run":lens.run,"rev":lens.outline.revision,"request":37}
    if not result.is_empty():
        expected.point = result
    var actual := query({"u":uv.x,"v":uv.y})
    check(actual==JSON.parse_string(JSON.stringify(expected)),detail+": "+str(actual))

func canvas_bounds() -> void:
    var world := Node2D.new()
    root.size = Vector2i(1280,800)
    prepare(world)
    expect(Vector2(0.25,0.275),{"x":160,"y":90},"2x scale and top offset")
    expect(Vector2(0.5,0.049),{},"top bar")
    expect(Vector2(0.5,0.951),{},"bottom bar")
    root.size = Vector2i(1024,432)
    expect(Vector2(0.3125,0.75),{"x":160,"y":270},"side offset")
    expect(Vector2(0.124,0.5),{},"left bar")
    expect(Vector2(0.876,0.5),{},"right bar")
    root.size = Vector2i(640,360)
    expect(Vector2.ZERO,{"x":0,"y":0},"origin")
    expect(Vector2.ONE,{"x":640,"y":360},"normalized upper bound")
    world.position = Vector2(12.34567,-98.76543)
    expect(Vector2.ZERO,{"x":-12.346,"y":98.765},"rounded to thousandths")
    world.position = Vector2(-1000000,1000000)
    expect(Vector2.ZERO,{"x":1000000,"y":-1000000},"coordinate limits")
    expect(Vector2(0.5,0.5),{},"out of range")
    world.transform = Transform2D(Vector2.ZERO,Vector2.DOWN,Vector2.ZERO)
    expect(Vector2(0.5,0.5),{},"singular 2D root")
    world.transform = Transform2D.IDENTITY
    root.canvas_transform = Transform2D(Vector2.RIGHT,Vector2.ZERO,Vector2.ZERO)
    expect(Vector2(0.5,0.5),{},"singular canvas")
    finish()

func camera_2d() -> void:
    root.size = Vector2i(911,397)
    var world := Node2D.new()
    world.transform = Transform2D(0.43,Vector2(1.2,0.8),0.21,Vector2(82,-19))
    var camera := Camera2D.new()
    camera.zoom = Vector2(1.6,1.4)
    camera.position = Vector2(12,-8)
    world.add_child(camera)
    var target := Node2D.new()
    target.position = Vector2(32.125,-17.875)
    world.add_child(target)
    prepare(world)
    camera.make_current()
    camera.force_update_scroll()
    check(root.canvas_transform!=Transform2D.IDENTITY,"missing Camera2D transform")
    lens.receive(['{"op":"blur"}']) # Dragging from the shelf need not focus the game.
    for pan in [Vector2.ZERO,Vector2(25,-14)]:
        root.canvas_transform = root.canvas_transform.translated(pan)
        root.global_canvas_transform = Transform2D(-0.04,Vector2(-45,12))
        var saved := root.canvas_transform
        var pixel := target.get_viewport_transform()*target.global_position
        expect(pixel/Vector2(root.size),{"x":32.125,"y":-17.875},"2D camera, pan, rotated and scaled root")
        check(saved==root.canvas_transform and not lens.focused,"query changed canvas or focus")
    expect(Vector2(0.95,0.2),{},"global canvas transform cannot move the bars")
    finish()

func guards() -> void:
    root.size = Vector2i(640,360)
    var world := Node2D.new()
    var item := Node2D.new()
    item.position = Vector2(125,156)
    world.add_child(item)
    prepare(world)
    lens.selected = str(item.get_instance_id())
    lens.publish()
    var seq := lens.outline.sequence
    var rev := lens.outline.revision
    var selection := lens.selected
    for invalid in [{"run":"retired"},{"rev":rev+1},{"rev":null},{"rev":true},{"path":"unexpected"},{"bytes":[]},
            {"channel":"wrong"},{"channel":1},{"run":7},{"rev":"1"},{"request":null},{"request":-1},
            {"request":0},{"request":2147483648},{"request":1.25},{"request":true},{"request":"1"},
            {"u":-0.01},{"v":1.01},{"v":"0.5"},{"u":null},{"u":false}]:
        check(query(invalid).is_empty(),"accepted invalid placement command: "+str(invalid))
    for serial in [1,2147483647]:
        check(query({"request":serial}).get("request")==serial,"lost request serial")
    expect(Vector2(0.5,0.5),{"x":320,"y":180},"selection must not control placement")
    check(lens.outline.sequence==seq and lens.selected==selection and lens.moves.edits.is_empty(),"placement changed Inspect state")
    var press := InputEventMouseButton.new()
    press.button_index = MOUSE_BUTTON_LEFT
    press.button_mask = MOUSE_BUTTON_MASK_LEFT
    press.pressed = true
    press.position = item.position
    lens._input(press)
    var motion := InputEventMouseMotion.new()
    motion.button_mask = MOUSE_BUTTON_MASK_LEFT
    motion.position = item.position+Vector2(40,0)
    lens._input(motion)
    check(lens.moves.active() and item.position.x==165,"missing drag preview")
    check(query().is_empty() and lens.moves.active() and item.position.x==165,"query canceled a live drag")
    lens.moves.cancel()
    world.add_child(Node.new())
    check(query().is_empty(),"tree has unpublished changes")
    lens.publish()
    check(query({"rev":rev}).is_empty(),"accepted old revision")
    lens.receive([JSON.stringify({"run":lens.run,"op":"mode","id":"play"})])
    check(not paused and query().is_empty(),"answered during Play")
    lens.receive([JSON.stringify({"run":lens.run,"op":"mode","id":"inspect"})])
    current_scene = null
    check(query().is_empty(),"answered after scene replacement")
    current_scene = world
    finish()

func camera_3d() -> void:
    root.size = Vector2i(911,397)
    var world := Node3D.new()
    world.position = Vector3(3,4,9)
    world.rotation = Vector3(0.56,0.29,-0.15)
    world.scale = Vector3(1.2,0.7,1.6)
    var game := Camera3D.new()
    world.add_child(game)
    prepare(world)
    var eye := lens.eye
    check(lens.game_camera==game and eye!=game,"no separate Inspect camera")
    eye.global_position = world.to_global(Vector3(2,6,9))
    eye.look_at(world.global_position)
    eye.h_offset = 0.12
    var target := world.to_global(Vector3(1.125,0,-0.625))
    for mode in 3:
        if mode==0:
            eye.set_perspective(65,0.1,100)
        elif mode==1:
            eye.set_orthogonal(10,0.1,100)
        else:
            eye.set_frustum(0.1,Vector2(0.01,-0.02),0.1,100)
        var pixel := root.get_final_transform()*eye.unproject_position(target)
        var saved := eye.global_transform
        expect(pixel/Vector2(root.size),{"x":1.125,"y":0,"z":-0.625},"local ground, camera projection "+str(mode))
        check(eye.global_transform==saved and game.transform==Transform3D.IDENTITY,"query moved a camera")
    expect(Vector2(0.05,0.5),{},"3D pillarbox")
    game.make_current()
    expect(Vector2(0.5,0.5),{},"Inspect camera displaced")
    finish()

func ground_guards() -> void:
    root.size = Vector2i(1280,800)
    var world := Node3D.new()
    prepare(world)
    var eye := lens.eye
    var center := Vector2(0.5,0.5)
    expect(center,{"x":0,"y":0,"z":0},"Inspect fallback camera")
    var press := InputEventMouseButton.new()
    press.pressed = true
    press.button_index = MOUSE_BUTTON_RIGHT
    lens._input(press)
    check(query().is_empty() and lens.flying,"query interrupted flight")
    lens.receive(['{"op":"cancel"}'])
    eye.transform = Transform3D(Basis.IDENTITY,Vector3(0,2,5))
    expect(center,{},"parallel ray")
    expect(Vector2(0.5,0.25),{},"ground behind the camera")
    eye.look_at(Vector3.ZERO)
    eye.set_perspective(70,0.05,2)
    expect(center,{},"ground beyond far plane")
    eye.set_perspective(70,6,100)
    expect(center,{},"ground before near plane")
    eye.set_perspective(70,0.05,100)
    eye.position.x = 1000001
    expect(center,{},"3D coordinate limit")
    eye.position.x = 0
    world.scale = Vector3(1,10000000,1)
    root.global_canvas_transform = Transform2D(0.3,Vector2(70,21))
    expect(center,{"x":0,"y":0,"z":0},"ground independent of local Y scale and 2D canvas")
    world.transform = Transform3D(Basis(Vector3.ZERO,Vector3.UP,Vector3.BACK),Vector3.ZERO)
    expect(center,{},"singular 3D root")
    finish()

func verify() -> void:
    canvas_bounds()
    camera_2d()
    guards()
    camera_3d()
    ground_guards()
    prepare(Node.new())
    expect(Vector2(0.5,0.5),{},"unsupported root")
    finish()
    if not failed:
        print("DROP_OK")
    quit(1 if failed else 0)
