extends Node2D

# Each leg ends at a hard stop. Holding an arrow can never skip an objective.
enum Phase { MENU, SEARCH, BLOCKED, CARRY, UNLOCK, CROSS, FINISH }

var phase := Phase.MENU
@onready var hero = $Hero
@onready var key: Node2D = $Level/Key
@onready var gate: Node2D = $Level/Gate
@onready var tower: Node2D = $Level/Lighthouse
@onready var stop_x := gate.position.x - 44.0


func _unhandled_key_input(event: InputEvent) -> void:
	if not event is InputEventKey or not event.pressed or event.echo:
		return
	if event.keycode == KEY_R or event.physical_keycode == KEY_R:
		get_tree().reload_current_scene()
	elif event.is_action_pressed("ui_accept"):
		match phase:
			Phase.MENU:
				phase = Phase.SEARCH
				$HUD/Controls.text = "Left / Right: move     R: reset"
				_show_goal(1, "Find the key", "Walk left to pick up the brass key.")
			Phase.UNLOCK:
				phase = Phase.CROSS
				gate.hide()
				_show_goal(3, "Light the lamp", "Gate open. Walk right to the tower.")


func _physics_process(delta: float) -> void:
	if phase == Phase.MENU or phase == Phase.FINISH:
		return
	var end_x := tower.position.x if phase == Phase.CROSS else stop_x
	hero.walk(delta, key.position.x, end_x)
	var x: float = hero.position.x
	match phase:
		Phase.SEARCH, Phase.BLOCKED:
			if x <= key.position.x + 14.0:
				phase = Phase.CARRY
				key.hide()
				hero.lit = true
				_show_goal(2, "Open the gate", "Key found! Walk right to the gate.")
			elif phase == Phase.SEARCH and x >= stop_x:
				phase = Phase.BLOCKED
				var rattle := gate.create_tween()
				rattle.tween_property(gate, "rotation", 0.08, 0.06)
				rattle.tween_property(gate, "rotation", -0.05, 0.09)
				rattle.tween_property(gate, "rotation", 0.0, 0.12)
				$HUD/Status.text = "Gate locked! Get the key on the left."
				$HUD/Status.modulate = Color("ff988e")
		Phase.CARRY, Phase.UNLOCK:
			if phase == Phase.CARRY and x >= stop_x - 12.0:
				phase = Phase.UNLOCK
				$HUD/Status.text = "Press Space or Enter to unlock the gate."
			elif phase == Phase.UNLOCK and x < stop_x - 12.0:
				phase = Phase.CARRY
				$HUD/Status.text = "Take the key back to the gate."
		Phase.CROSS:
			if x >= tower.position.x:
				phase = Phase.FINISH
				$Level/Lighthouse/Beam.show()
				$HUD/Chapter.text = "R O U T E   C O M P L E T E"
				$HUD/Title.text = "Safe passage!"
				$HUD/Status.text = "Lamp lit! The ships can come home."
				$HUD/Controls.text = "R   Return to menu"


func _show_goal(number: int, title: String, hint: String) -> void:
	$HUD/Chapter.text = "S T E P    0%d   /   03" % number
	$HUD/Title.text = title
	$HUD/Title.label_settings.font_size = 33
	$HUD/Status.text = hint
	$HUD/Status.modulate = Color.WHITE
