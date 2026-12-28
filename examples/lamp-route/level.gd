extends Node2D

const INK := Color("191c39")
const CREAM := Color("ffedc5")
const GOLD := Color("ffd06b")
const CORAL := Color("ef6560")

@onready var key: Node2D = $Key
@onready var gate: Node2D = $Gate
@onready var tower: Node2D = $Lighthouse
@onready var beam: Node2D = $Lighthouse/Beam
@onready var water: Node2D = $Ripples
@onready var key_height := key.position.y
var time := 0.0


func _ready() -> void:
	# Each prop draws in its own local space, independent of the static backdrop.
	key.draw.connect(_draw_key)
	gate.draw.connect(_draw_gate)
	tower.draw.connect(_draw_tower)
	beam.draw.connect(_draw_beam)
	beam.visibility_changed.connect(tower.queue_redraw)
	water.draw.connect(_draw_ripples)


func _process(delta: float) -> void:
	time += delta
	key.position.y = key_height + roundf(4.0 * sin(time * 3.4))
	beam.rotation = sin(time * 1.4) * 0.04
	water.queue_redraw()


func _draw() -> void:
	# Bands of dusk and the first stars.
	_gradient(0, 90, Color("181c46"), Color("734d82"))
	_gradient(90, 197, Color("734d82"), Color("ffac87"))
	for i in 54:
		var p := Vector2((i * 197 + 51) % 640, (13 * i * i + 97 * i + 11) % 136)
		if p.x > 278 or p.y > 92:
			draw_circle(p, 1.0, Color("ffecdd99"))
	for p in [Vector2(32, 26), Vector2(301, 47), Vector2(490, 71), Vector2(583, 28)]:
		draw_line(p - Vector2(0, 6), p + Vector2(0, 6), GOLD, 2)
		draw_line(p - Vector2(4, 0), p + Vector2(4, 0), CREAM, 2)
	for r in [73, 60, 47]:
		draw_circle(Vector2(408, 136), r, Color("ffac7123"))
	draw_circle(Vector2(408, 136), 36, Color("ffe4aa"))
	for cloud in [Rect2(78, 124, 91, 3), Rect2(351, 151, 52, 3), Rect2(432, 109, 71, 3)]:
		draw_rect(cloud, Color("ffc2a0aa"))
		draw_rect(Rect2(cloud.position + Vector2(35, -6), Vector2(22, 2)), Color("ffceac88"))

	for p in [Vector2(325, 105), Vector2(344, 92)]:
		draw_polyline([p - Vector2(6, 3), p, p + Vector2(6, -3)], INK, 2, true)
	_peak(135, 118, 112, Color("90618a"), Color("d17c8e"))
	_peak(335, 134, 113, Color("98658d"), Color("d17c8e"))
	_peak(485, 144, 102, Color("90618a"), Color("bd778b"))
	_peak(246, 96, 120, Color("58497b"), Color("aa6b8e"))
	_peak(36, 105, 125, Color("383963"), Color("785685"))
	_peak(615, 96, 134, Color("514274"), Color("84628d"))
	_gradient(197, 258, Color("ed9391"), Color("405581"))
	for side in [1, -1]:
		draw_set_transform(Vector2(0 if side == 1 else 640, 204), 0, Vector2(side, 1))
		draw_colored_polygon([Vector2(0, -50), Vector2(275, 0), Vector2(0, 0)], Color("3c3863"))
		draw_colored_polygon([Vector2(0, -23), Vector2(178, 14), Vector2(0, 14)], Color("282d53"))
		for x in range(6, 168, 12):
			_pine(x, -13 + x * 0.14, 16 + (x * 71) % 23, Color("282d53"))
		for x in [1, 25, 47]:
			_pine(x, 54, 124 - x, INK)
	draw_set_transform(Vector2.ZERO)
	_draw_pier()


func _gradient(top: int, bottom: int, start: Color, end: Color) -> void:
	for y in range(top, bottom):
		draw_rect(Rect2(0, y, 640, 1), start.lerp(end, inverse_lerp(top, bottom, y)))


func _peak(x: float, y: float, half: float, shade: Color, face: Color) -> void:
	var tip := Vector2(x, y)
	var left := Vector2(x - half, 197)
	var right := Vector2(x + half, 197)
	draw_colored_polygon([left, tip, right], shade)
	draw_colored_polygon([tip, right, Vector2(x + 18, 197)], face)
	draw_colored_polygon([tip, tip.lerp(right, 0.3), tip + Vector2(8, 17),
		tip + Vector2(1, 26), tip + Vector2(-5, 17), tip.lerp(left, 0.26)], Color("ffbbab"))


func _pine(x: float, y: float, height: float, color: Color) -> void:
	for i in 3:
		var w := height * (0.10 + i * 0.04)
		var base := Vector2(x, y - height * (2 - i) * 0.22)
		draw_colored_polygon([base - Vector2(w, 0), base - Vector2(0, height * 0.55),
			base + Vector2(w, 0)], color)


func _draw_pier() -> void:
	draw_rect(Rect2(0, 258, 640, 102), INK)
	draw_rect(Rect2(0, 258, 640, 3), Color("ffc984"))
	for x in range(0, 640, 40):
		draw_rect(Rect2(x, 261, 39, 10), Color("ab6569"))
		draw_rect(Rect2(x + 4, 265, 3, 3), Color("653e57"))
		draw_rect(Rect2(x, 271, 39, 3), Color("643d58"))
	for x in range(0, 660, 80):
		draw_line(Vector2(x, 275), Vector2(x, 292), Color("383354"), 13)
		draw_line(Vector2(x, 294), Vector2(x + 24, 275), Color("383354"), 6)
	draw_rect(Rect2(19, 310, 3, 23), GOLD)


func _draw_ripples() -> void:
	for i in 24:
		var y := (i * 31) % 57
		var x := roundf(sin(time * 1.6 + i) * (28 + y * 0.6))
		water.draw_rect(Rect2(x - 10, y, 8 + i % 17, 2), Color("ffcf9599"))
		water.draw_rect(Rect2(x * 2 - 106, y, 14, 1), Color("ffeec553"))
	if beam.visible:
		# A skiff follows the light into the bay.
		var boat := Vector2(-104 + 54 * sin(time * 0.35), 23 + sin(time * 2.0))
		water.draw_set_transform(boat)
		water.draw_colored_polygon([Vector2(-14, 0), Vector2(15, 0), Vector2(9, 6), Vector2(-9, 6)], INK)
		water.draw_colored_polygon([Vector2(-10, -2), Vector2(2, -19), Vector2(2, -2)], CREAM)
		water.draw_circle(Vector2(7, -3), 2, GOLD)


func _draw_key() -> void:
	key.draw_circle(Vector2.ZERO, 30, Color("ffd35c44"))
	key.draw_circle(Vector2.ZERO, 23, INK)
	key.draw_circle(Vector2(-8, 0), 9, GOLD)
	key.draw_circle(Vector2(-8, 0), 4, INK)
	key.draw_rect(Rect2(0, -3, 17, 5), GOLD)
	for x in [5, 13]:
		key.draw_rect(Rect2(x, 1, 4, 6), GOLD)
	key.draw_line(Vector2(6, -13), Vector2(6, -7), CREAM, 2)
	key.draw_line(Vector2(3, -10), Vector2(9, -10), CREAM, 2)


func _draw_gate() -> void:
	for x in [-16, 16]:
		gate.draw_rect(Rect2(x - 4, -51, 8, 51), INK)
		gate.draw_circle(Vector2(x, -51), 5, GOLD)
	for y in [-45, -15]:
		gate.draw_rect(Rect2(-16, y, 32, 5), INK)
	gate.draw_circle(Vector2(0, -28), 19, INK)
	gate.draw_arc(Vector2(0, -31), 7, PI, TAU, 20, CREAM, 4, true)
	gate.draw_rect(Rect2(-11, -31, 22, 14), CORAL)
	gate.draw_circle(Vector2(0, -25), 3, INK)
	gate.draw_rect(Rect2(-2, -24, 4, 5), INK)


func _draw_tower() -> void:
	# Taper the walls, with a cool side facing away from the sun.
	var walls := [Vector2(-27, 0), Vector2(-15, -114), Vector2(15, -114), Vector2(27, 0)]
	tower.draw_colored_polygon(walls, CREAM)
	tower.draw_colored_polygon([Vector2(-22, -47), Vector2(-19, -76),
		Vector2(19, -76), Vector2(22, -47)], CORAL)
	tower.draw_colored_polygon([Vector2(9, 0), Vector2(5, -114), walls[2], walls[3]], Color("51345d55"))
	for y in [-97, -68]:
		tower.draw_rect(Rect2(-4, y, 8, 13), INK)
		if beam.visible:
			tower.draw_rect(Rect2(-2, y + 2, 4, 9), GOLD)
	tower.draw_circle(Vector2(0, -24), 11, INK)
	tower.draw_rect(Rect2(-11, -24, 22, 24), INK)
	tower.draw_rect(Rect2(-17, -140, 34, 26), INK)
	tower.draw_rect(Rect2(-12, -136, 24, 19), Color("716184"))
	tower.draw_line(Vector2(0, -163), Vector2(0, -140), INK, 3)
	tower.draw_colored_polygon([Vector2(-23, -140), Vector2(0, -155), Vector2(23, -140)], CORAL)
	tower.draw_circle(Vector2(0, -163), 3, GOLD)
	tower.draw_rect(Rect2(-25, -116, 50, 7), INK)
	for x in [-24, -17, 17, 24]:
		tower.draw_rect(Rect2(x - 1, -125, 2, 11), INK)
	tower.draw_rect(Rect2(-25, -125, 50, 2), INK)


func _draw_beam() -> void:
	beam.draw_colored_polygon([Vector2.ZERO, Vector2(-600, -37), Vector2(-600, 83)], Color("fff8ad55"))
	for r in [55, 38, 25]:
		beam.draw_circle(Vector2.ZERO, r, Color("ffdd643d"))
	beam.draw_circle(Vector2.ZERO, 10, Color("fffec4"))
