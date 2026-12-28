# Synthetic scenes created only in the disposable copy by scripts/tree-test.
extends Node2D
@export var size: int = 2000

func _ready() -> void:
    var folder := Node2D.new()
    folder.name = "Deep"
    add_child(folder)
    for i in 30:
        var child := Node.new()
        child.name = "D"+str(i)
        folder.add_child(child)
        folder = child
    for i in range(size-38):
        var n:Node = Node.new() if i%7==0 else Node2D.new()
        n.name = "Ada"+str(i) if i!=size-39 else "Işık"
        add_child(n)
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
        add_child(area)
