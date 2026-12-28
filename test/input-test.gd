# The fixture is a game, not a controller for the bridge. It only reacts to
# engine input, including the normal InputMap and GUI dispatch paths.
extends Node2D

var text: String:
    get:
        push_error("Unexpected script getter")
        return "secret"

class GuardedLabel extends Label:
    @warning_ignore("native_method_override")
    func get_text() -> String:
        push_error("Unexpected script method")
        return "secret"

var idle_edges := ""
var physics_edges := ""
var clicks := 0

func _ready() -> void:
    var guarded := GuardedLabel.new()
    guarded.name = "Guarded"
    guarded.text = "Native"
    $HUD.add_child(guarded)
    $HUD/Go.pressed.connect(on_click)

func _input(event: InputEvent) -> void:
    if event is InputEventKey:
        print("GAME_KEY ", JSON.stringify([event.keycode, event.physical_keycode, event.pressed]))
    if event is InputEventMouseButton:
        print("GAME_MOUSE ", JSON.stringify([event.position.x, event.position.y, event.button_index, event.pressed]))

func _physics_process(_dt: float) -> void:
    if Input.is_action_just_pressed("ui_right"):
        physics_edges += "+"
    if Input.is_action_just_released("ui_right"):
        physics_edges += "-"
    if Input.is_action_pressed("ui_right") and Input.is_physical_key_pressed(KEY_RIGHT):
        $Player.position.x += 1

func _process(_dt: float) -> void:
    if Input.is_action_just_pressed("ui_right"):
        idle_edges += "+"
    if Input.is_action_just_released("ui_right"):
        idle_edges += "-"
    if Input.is_key_pressed(KEY_D) and Input.is_physical_key_pressed(KEY_D):
        $Player.position.y -= 1
    $HUD/Edges.text = idle_edges + "/" + physics_edges

func on_click() -> void:
    clicks += 1
    $HUD/Go.text = "Pressed %d" % clicks
    await get_tree().create_timer(0.2).timeout
    $HUD/Status.text = "Gate open"
