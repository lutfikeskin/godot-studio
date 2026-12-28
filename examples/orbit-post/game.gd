extends Node2D

const GOLD := Color("ffcb66")
const MINT := Color("68fadd")
const BOX := 312.0
const DOCK := 534.0
@onready var pilot = $Pilot
@onready var hud = $HUD
var t := 0.0

func _input(event):
	if hud.won and event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_R or event.physical_keycode == KEY_R:
			var flag := get_node("Victory")
			remove_child(flag)
			flag.queue_free()
			pilot.position.x = 86
			pilot.facing = 1.0
			pilot.cargo = false
			hud.won = false

func _process(delta):
	t += delta
	if not hud.won:
		var axis := Input.get_axis("ui_left", "ui_right")
		pilot.thrust = axis != 0
		if pilot.thrust:
			pilot.facing = signf(axis)
		pilot.position.x = wrapf(pilot.position.x + axis * 165 * minf(delta,0.1), -28, 668)
		if absf(pilot.position.x - BOX) < 24:
			pilot.cargo = true
		hud.early = not pilot.cargo and absf(pilot.position.x - DOCK) < 54
		if pilot.cargo and absf(pilot.position.x - DOCK) < 18:
			pilot.position.x = DOCK
			pilot.thrust = false
			pilot.cargo = false
			hud.won = true
			var flag := Node.new()
			flag.name = "Victory"
			add_child(flag)
		hud.cargo = pilot.cargo or hud.won
		hud.queue_redraw()
	queue_redraw()

func sky():
	draw_rect(Rect2(0,0,640,360), Color("090f27"))
	for i in 115:
		var p := Vector2((i*i*37+13*i)%641, 65+(i*73)%214)
		var r := 1.0 + 0.55 * sin(i + t*2)
		draw_circle(p, r, Color("8296ca"))
		if i%11 == 0:
			draw_line(p-Vector2(0,4), p+Vector2(0,4), Color("cbddff"))
			draw_line(p-Vector2(3,0), p+Vector2(3,0), Color("cbddff"))
	var planet := Vector2(150,114)
	for i in 5:
		draw_circle(planet, 38+i*6, Color("7754ff0a"))
	var tilt := Vector2(1,0.24)
	draw_set_transform(planet,-0.31,tilt)
	draw_arc(Vector2.ZERO,63,PI,TAU,48,Color("675baf"),8,true)
	draw_set_transform(planet)
	draw_circle(Vector2.ZERO,36,Color("9574f7"))
	draw_circle(Vector2(2,2),35,Color("5943ad"))
	draw_circle(Vector2(6,6),30,Color("362c77"))
	draw_set_transform(planet,-0.31,tilt)
	draw_arc(Vector2.ZERO,63,0,PI,48,Color("b19cfb"),9,true)
	draw_set_transform(Vector2.ZERO)

func _draw():
	sky()
	for x in range(0,640,16):
		draw_line(Vector2(x,190), Vector2(x+7,190), Color("485481"),2)
	draw_set_transform(Vector2(DOCK,190))
	draw_circle(Vector2.ZERO,49,Color("48fce117"))
	draw_circle(Vector2.ZERO,34,Color("154660"))
	draw_arc(Vector2.ZERO,37,0,TAU,64,Color("7395be"),9,true)
	draw_arc(Vector2.ZERO,31,0,TAU,64,MINT,3,true)
	for x in [-40,40]:
		draw_rect(Rect2(x-8,-24,16,48), Color("cedfff"))
		draw_rect(Rect2(x-8,-14,16,28), Color("284673"))
		for y in [-8,0,8]:
			draw_rect(Rect2(x-4,y-2,8,4), MINT)
	if hud.won:
		for i in 26:
			var ray := Vector2.from_angle(i*TAU/26 + t*0.3)
			var pos := ray * (53 + fmod(i*11+t*26,24))
			draw_line(pos,pos+ray*6,GOLD if i%2 else MINT,3,true)
		return
	if not pilot.cargo:
		draw_set_transform(Vector2(BOX,190+4*sin(t*3)))
		draw_circle(Vector2.ZERO,27,Color("ffae4926"))
		draw_rect(Rect2(-15,-12,30,26),Color("e58235"))
		draw_rect(Rect2(-17,-14,34,9),GOLD)
		draw_rect(Rect2(-4,-14,8,28),Color("fff4c7"))
	var tint := MINT if pilot.cargo else GOLD
	draw_set_transform(Vector2(DOCK if pilot.cargo else BOX,125+4*sin(t*4)))
	for x in [-9,9]:
		draw_line(Vector2(x,0),Vector2(0,8),tint,4,true)
