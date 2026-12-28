extends Node2D

const INK := Color("201e3d")
const BRASS := Color("ffbf45")
const ICE := Color("80f6e2")

@export var speed := 180.0
var facing := -1.0
var stride := 0.0
var lit := false
var time := 0.0


func walk(delta: float, left: float, right: float) -> void:
	var axis := Input.get_axis("ui_left", "ui_right")
	var next := clampf(position.x + axis * speed * delta, left, right)
	stride = sin(time * 19.0) if axis != 0.0 and next > left and next < right else 0.0
	if axis != 0.0:
		facing = signf(axis)
	position.x = next


func _process(delta: float) -> void:
	time += delta
	queue_redraw()


func _draw() -> void:
	draw_rect(Rect2(-15, -1, 30, 3), Color("201e3d88"))
	for foot in [-1, 1]:
		var step := roundf(foot * stride * 5.0)
		draw_rect(Rect2(foot * 5 + step - 4, -9, 8, 9 - maxf(0, step)), INK)

	# A rain cape, a sea-green scarf and a tiny hood with two bright eyes.
	var bounce := roundf(2.0 * absf(stride) + sin(time * 3.0))
	draw_set_transform(Vector2(0, -bounce), 0, Vector2(facing, 1))
	draw_line(Vector2(-6, -22), Vector2(-22, -19 + 2 * sin(time * 5)), ICE, 5)
	draw_colored_polygon([Vector2(-14, -5), Vector2(0, -36), Vector2(14, -5)], INK)
	draw_colored_polygon([Vector2(-11, -7), Vector2(0, -33), Vector2(11, -7)], BRASS)
	draw_circle(Vector2(0, -31), 14, INK)
	draw_circle(Vector2(0, -31), 12, BRASS)
	draw_circle(Vector2(4, -30), 8, INK)
	for x in [3, 8]:
		draw_rect(Rect2(x, -33, 2, 5), Color("fff8ce"))
	draw_rect(Rect2(-10, -22, 20, 5), ICE)
	draw_circle(Vector2(-6, -39), 2, Color("fff8ce"))

	# The keeper's hand lamp kindles on picking up the key.
	var lamp := Vector2(15, -11 + roundf(stride * 2.0))
	draw_line(Vector2(6, -14), lamp + Vector2(0, -5), INK, 4)
	if lit:
		draw_circle(lamp, 14 + sin(time * 6), Color("ffdc6044"))
	draw_rect(Rect2(lamp - Vector2(5, 6), Vector2(10, 12)), INK)
	draw_rect(Rect2(lamp - Vector2(3, 4), Vector2(6, 8)), Color("fff697") if lit else Color("727399"))
