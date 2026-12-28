# Real pointer event -> Godot physics hit -> either full publish or the branch containing the hit.
extends "res://probe.gd"
var pending_setup := false
var path_mode := ""

func _ready() -> void:
    set_process(false)
    set_physics_process(true)
    call_deferred("start_study")

func request(args:Array) -> void:
    var cmd:Dictionary = JSON.parse_string(args[0])
    if not cmd.has("total"):
        return
    path_mode=cmd.op
    if cmd.total!=current.get_meta("size",0):
        for child in current.get_children():
            child.free()
        available.clear()
        current.set_meta("size",cmd.total)
        for i in range(int(cmd.total)-7):
            var n:=Node2D.new()
            n.name="Filler"+str(i)
            current.add_child(n)
        for i in 2:
            var area:=Area2D.new()
            area.name="Left" if i==0 else "Right"
            area.position=Vector2(200+240*i,180)
            var shape:=CollisionShape2D.new()
            shape.name="Collider"
            var rect:=RectangleShape2D.new()
            rect.size=Vector2(90,90)
            shape.shape=rect
            area.add_child(shape)
            var box:=Polygon2D.new()
            box.name="Marker"
            box.polygon=PackedVector2Array([Vector2(-45,-45),Vector2(45,-45),Vector2(45,45),Vector2(-45,45)])
            box.color=Color.MEDIUM_TURQUOISE if i==0 else Color.ORANGE
            area.add_child(box)
            current.add_child(area)
        pending_setup=true
    else:
        transport.report("{}")

func _input(event:InputEvent)->void:
    if event is InputEventMouseButton and event.pressed and event.button_index==MOUSE_BUTTON_LEFT:
        point=event.position
        get_viewport().set_input_as_handled()

func _physics_process(_dt:float)->void:
    if pending_setup:
        pending_setup=false
        transport.report("{}")
    if not point.is_finite():
        return
    var hit:=Probe.pick(current,point)
    point=Vector2.INF
    if hit.status!="hit":
        transport.deliver(JSON.stringify(hit))
        return
    selected=hit.node.instance
    if path_mode=="full":
        variant="full"
        publish("hit")
        return
    # Reuse the description already returned by the picking code.
    var n:=instance_from_id(selected.to_int()) as Node
    var parent:=n.get_parent()
    # Always fill the 48-row window, even for the last two hits.
    var offset:=clampi(n.get_index()-PAGE/2,0,maxi(0,parent.get_child_count()-PAGE))
    var block:=read_page(parent,offset)
    var kids:=read_page(n)
    if resolve_target(selected)!=n:
        transport.deliver('{"type":"stale"}')
        return
    emit({"type":"jump","run":run,"revision":revision,"target":hit.node,"page":block,"kids":kids})
