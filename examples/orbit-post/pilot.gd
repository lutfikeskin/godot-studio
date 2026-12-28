extends Node2D

const ICE := Color("c1fbff")
const RED := Color("ff6169")
var cargo := false
var facing := 1.0
var thrust := false
var time := 0.0

func _process(delta):
	time += delta
	position.y = 190 + 3 * sin(time * 3)
	queue_redraw()

func _draw():
	draw_set_transform(Vector2.ZERO, 0, Vector2(facing, 1))
	var jet := (33 if thrust else 8) + 4 * sin(time * 36)
	draw_circle(Vector2(-22, 0), 18, Color("55dcff29"))
	draw_colored_polygon(PackedVector2Array([Vector2(-19,-6), Vector2(-21-jet,0), Vector2(-19,6)]), Color("40c4ff"))
	draw_line(Vector2(-18,0), Vector2(-21-jet*0.6,0), ICE, 3)
	draw_rect(Rect2(-22,-7,7,14), RED)
	draw_circle(Vector2(5,-5), 11, ICE)
	draw_circle(Vector2(5,-5), 9, Color("245598"))
	draw_arc(Vector2(5,-5), 6, 4, 5, 8, ICE, 2, true)
	draw_colored_polygon(PackedVector2Array([Vector2(-18,-6), Vector2(17,-6), Vector2(28,1), Vector2(14,9), Vector2(-15,9)]), Color.WHITE)
	draw_colored_polygon(PackedVector2Array([Vector2(-13,2), Vector2(7,2), Vector2(-17,15), Vector2(-21,15)]), RED)
	draw_circle(Vector2(15,1), 3, RED)
	if cargo:
		draw_rect(Rect2(-19,-18,13,13), Color("ffb545"))
		draw_rect(Rect2(-14,-18,3,6), Color.WHITE)
