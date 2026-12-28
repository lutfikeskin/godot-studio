# Focus and pan must account for the actual projection and keep a
# following game camera independent of temporary editor interactions.
extends SceneTree
const Lens = preload("res://headless_lens.gd")
const Gizmo = preload("res://__studio/move_gizmo.gd")
var lens: Lens
var failed:=false

func verify_case(ok:bool, detail:String) -> void:
    if not ok:
        failed = true
        push_error(detail)

func _initialize() -> void:
    call_deferred("verify")

func event(kind:int, p:Vector2) -> InputEventMouse:
    var e: InputEventMouse
    if kind==1:
        e = InputEventMouseMotion.new()
    else:
        e = InputEventMouseButton.new()
        e.button_index = MOUSE_BUTTON_LEFT
        e.pressed = kind==0
    e.button_mask = MOUSE_BUTTON_MASK_LEFT if kind!=2 else 0
    e.position = p
    return e

func prepare(scene:Node,target:Node) -> void:
    current_scene=scene
    lens=Lens.new()
    root.add_child(lens)
    lens.begin_scene(scene,"test")
    lens.selected=str(target.get_instance_id())
    lens.publish()

func finish() -> void:
    lens.restore()
    lens.free()
    current_scene.free()
    paused=false

func camera2d() -> void:
    var world:=Node2D.new()
    var player:=Node2D.new()
    var visual:=Sprite2D.new()
    var camera:=Camera2D.new()
    player.position=Vector2(100,100)
    visual.texture=PlaceholderTexture2D.new()
    visual.texture.size=Vector2(40,40)
    root.add_child(world)
    world.add_child(player)
    player.add_child(visual)
    player.add_child(camera)
    camera.make_current()
    await process_frame
    await process_frame
    prepare(world,player)

    lens.frame_target(player)
    var a:=root.canvas_transform
    await process_frame
    await process_frame
    var g:=Gizmo.handles(player,null)
    verify_case(root.canvas_transform==a and g.center.distance_to(Vector2(320,180))<0.1,"focus center")
    lens._input(event(0,g.center))
    lens._input(event(1,g.center+Vector2(40,25)))
    await process_frame
    await process_frame
    verify_case(root.canvas_transform==a and lens.moves.active() and Gizmo.handles(player,null).center.distance_to(Vector2(360,205))<0.1,"Camera2D followed Inspect drag")
    lens._input(event(2,g.center+Vector2(40,25)))
    await process_frame
    verify_case(lens.moves.edits.size()==1 and root.canvas_transform==a,"camera moved on release")
    lens.edit_history(false)
    await process_frame
    verify_case(root.canvas_transform==a and Gizmo.handles(player,null).center.distance_to(Vector2(320,180))<0.1,"camera moved on undo")
    lens.edit_history(true)
    await process_frame
    verify_case(root.canvas_transform==a and Gizmo.handles(player,null).center.distance_to(Vector2(360,205))<0.1,"camera moved on redo")
    visual.offset=Vector2(100,0)
    lens.center()

    lens.frame_target(player)
    verify_case(not Gizmo.handles(player,null).is_empty(),"focus hid the pivot of an offset sprite")
    verify_case(root.get_visible_rect().encloses(Gizmo._screen_rect(player,null)),"focus clipped the sprite")
    lens.receive([JSON.stringify({"run":lens.run,"op":"mode","id":"play"})])
    await process_frame
    await process_frame
    verify_case(Gizmo.handles(player,null).center.distance_to(Vector2(320,180))<0.1,"Camera2D did not resume following in Play")
    finish()
    await process_frame

func camera3d(mode:int,at:Vector3,scale:float=1.0) -> void:
    var world:=Node3D.new()
    var player:=MeshInstance3D.new()
    var camera:=Camera3D.new()
    player.mesh=BoxMesh.new()
    player.mesh.size=Vector3(2,2,2)
    var excluded:=MeshInstance3D.new()
    excluded.mesh=BoxMesh.new()
    excluded.layers=2
    excluded.position.x=250
    player.add_child(excluded)
    camera.cull_mask=1
    root.add_child(world)
    world.add_child(player)
    world.add_child(camera)
    player.position=at
    camera.position=at + Vector3(0,0,10)
    camera.scale=Vector3.ONE*scale
    if mode==0:
        camera.set_perspective(70,0.05,100)
    elif mode==1:
        camera.set_orthogonal(10,0.05,100)
    else:
        camera.set_frustum(0.02,Vector2.ZERO,0.05,100)
    camera.make_current()
    await process_frame
    prepare(world,player)
    var eye:=lens.eye
    var saved_camera:=camera.global_transform
    lens.frame_target(player)
    verify_case(not Gizmo.handles(player,eye).is_empty() and eye.is_position_in_frustum(player.global_position),"framed origin is not visible")
    var bounds:=Gizmo._screen_rect(player,eye)
    verify_case(bounds.has_area() and root.get_visible_rect().encloses(bounds),"focus failed to fit the box")
    var drag:=event(1,Vector2(360,200)) as InputEventMouseMotion
    drag.button_mask=MOUSE_BUTTON_MASK_MIDDLE
    drag.relative=Vector2(40,20)
    drag.shift_pressed=true
    lens._input(drag)
    var projected:=eye.unproject_position(player.global_position)
    verify_case(projected.distance_to(Vector2(360,200))<0.01,"wrong pan distance")
    verify_case(camera.global_transform==saved_camera,"pan mutated the game camera")
    finish()
    await process_frame

# The viewport may still receive commands as the user changes mode.
# No deferred physics writes or held flight state should survive cancellation.
func synced_body(body: Node) -> void:
    var world: Node = Node2D.new() if body is Node2D else Node3D.new()
    root.add_child(world)
    world.add_child(body)
    if body is Node2D:
        body.position=Vector2(200,120)
    else:
        var camera:=Camera3D.new()
        world.add_child(camera)
        camera.position=Vector3(0,0,5)
        camera.make_current()
    await physics_frame
    await physics_frame
    prepare(world,body)
    var original: Variant = body.position
    verify_case(lens.last.items[0].get("readOnly",false),"physics-synced body exposed as editable")
    var p:Vector2=Gizmo.handles(body,lens.eye).center
    var q:=p+Vector2(80,0)
    lens.moves.set_axis(body,0,original.x+60.0,original.x)
    lens._input(event(0,p))
    lens._input(event(1,q))
    lens.receive([JSON.stringify({"op":"cancel"})])
    lens._input(event(2,q))
    lens.receive([JSON.stringify({"run":lens.run,"op":"mode","id":"play"})])
    await physics_frame
    await physics_frame
    verify_case(body.position==original and lens.moves.edits.is_empty(),"a read-only move leaked into Play")
    finish()
    await process_frame

class Reactive:
    extends Node2D
    var armed := false
    func _notification(what: int) -> void:
        if what==NOTIFICATION_LOCAL_TRANSFORM_CHANGED and armed:
            armed = false
            position.y = 210

func notifications() -> void:
    var world:=Node2D.new()
    var item:=Reactive.new()
    root.add_child(world)
    world.add_child(item)
    prepare(world,item)
    item.set_notify_local_transform(true)
    for numeric in [true,false]:
        item.position=Vector2(100,100)
        item.armed=true
        if numeric:
            lens.moves.set_axis(item,0,120,100)
        else:
            lens._input(event(0,Vector2(132,100)))
            lens._input(event(1,Vector2(152,100)))
            lens._input(event(2,Vector2(162,100)))
        lens.edit_history(false)
        verify_case(item.position==Vector2(100,210),"transform hook overwritten by the editor")
    finish()
    await process_frame

func camera_guards() -> void:
    var world:=Node3D.new()
    var parent:=Node3D.new()
    var item:=Node3D.new()
    var camera:=Camera3D.new()
    root.add_child(world)
    world.add_child(parent)
    parent.add_child(item)
    world.add_child(camera)
    item.position=Vector3(0.06,0.07,0)
    camera.position=Vector3(0,0,0.4)
    camera.make_current()
    await process_frame
    prepare(world,item)
    var g:=Gizmo.handles(item,lens.eye)
    var start:Vector2=g.center+g.axes[2].normalized()*32
    var delta:Vector2=lens.eye.unproject_position(item.position+Vector3.BACK*0.28)-g.center
    verify_case(Gizmo.hit(g,start)==2,"expected a Z handle")
    for i in 3:
        var mouse:=event(i,start if i==0 else start+delta)
        mouse.ctrl_pressed=true
        lens._input(mouse)
    verify_case(item.position.z==0 and lens.moves.edits.is_empty(),"snap crossed the near plane")
    parent.scale = Vector3.ONE * 0.01
    item.position=Vector3.ZERO
    lens.moves.set_axis(item,0,0.01,0)
    verify_case(is_equal_approx(item.position.x,1.0),"small valid scale treated as singular")
    lens.edit_history(false)
    var center:=Vector2(320,180)
    lens._input(event(0,center))
    lens._input(event(1,center+Vector2(20,0)))
    verify_case(lens.moves.active() and item.position.x>0,"missing preview")
    camera.make_current()
    lens._input(event(2,center+Vector2(20,0)))
    verify_case(Gizmo.handles(item,lens.eye).is_empty() and item.position==Vector3.ZERO,"drag through displaced camera")
    lens.eye.make_current()
    lens.moves.enabled=false
    var right:=event(0,center) as InputEventMouseButton
    right.button_index=MOUSE_BUTTON_RIGHT
    lens._input(right)
    lens.receive([JSON.stringify({"op":"cancel"})])
    var key:=InputEventKey.new()
    key.keycode=KEY_W
    key.pressed=true
    lens._input(key)
    verify_case(not lens.flying and lens.moves.enabled,"stuck in flight after cancel")
    lens.moves.set_axis(item,0,0.5,0.0)
    lens.moves.set_axis(item,0,1.0,0.5)
    lens.edit_history(false)
    key.ctrl_pressed=true
    key.keycode=KEY_Z
    key.physical_keycode=KEY_Y
    lens._input(key)
    verify_case(item.position==Vector3.ZERO,"logical Ctrl+Z performed Redo")
    finish()
    await process_frame

func verify() -> void:
    root.size=Vector2i(640,360)
    await process_frame
    await notifications()
    await synced_body(AnimatableBody2D.new())
    await synced_body(AnimatableBody3D.new())
    await camera_guards()
    await camera2d()
    await camera3d(0,Vector3.ZERO)
    await camera3d(1,Vector3(120,0,0))
    await camera3d(2,Vector3.ZERO)
    await camera3d(0,Vector3.ZERO,0.1)
    if not failed:
        print("CAMERA_OK")
    quit(1 if failed else 0)
