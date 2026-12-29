extends Node3D

const SPEED := 4.2
const START := Vector3(-4, 0, 2)
@onready var ferry: Node3D = $Ferry
@onready var ticket: Node3D = $Ticket
@onready var barrier: Node3D = $Barrier
@onready var message: Label = $HUD/Status
var arrived := false

func _ready() -> void:
    for n in 50:
        var ripple := MeshInstance3D.new()
        ripple.mesh = $Waves/Ripple.mesh
        ripple.position = Vector3(-5.4 + (n * 47 % 98) * 0.11, 0.01, -2.7 + (n * 17 % 54) * 0.10)
        ripple.scale.x = 0.4 + (n % 4) * 0.25
        $Waves.add_child(ripple)
    for x in [-5.86, -3.5, -1.3, 1, 3.5, 5.86]:
        for z in [-3, 3]:
            if x == -5.86 and z == -3:
                continue
            var post := MeshInstance3D.new()
            post.mesh = $Waves/Post.mesh
            post.position = Vector3(x, 0.1, z)
            $Waves.add_child(post)

func _unhandled_key_input(event: InputEvent) -> void:
    if not event is InputEventKey or not event.pressed or event.echo:
        return
    if event.keycode == KEY_R:
        ferry.position = START
        barrier.show()
        ticket.show()
        arrived = false
        message.text = "Collect the gold pass"
    elif event.keycode == KEY_E and ferry.position.x > -0.6 and barrier.visible:
        if ticket.visible:
            message.text = "Locked · pass required"
        else:
            barrier.hide()
            message.text = "Cross to the teal dock"

func _physics_process(delta: float) -> void:
    if arrived:
        return
    var direction := Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down")
    var distance_this_frame := SPEED * minf(delta, 0.05)
    ferry.position += Vector3(direction.x, 0, direction.y) * distance_this_frame
    ferry.position.x = clampf(ferry.position.x, -5.4, 0.45 if barrier.visible else 5.4)
    ferry.position.z = clampf(ferry.position.z, -2.5, 2.5)
    if ticket.visible and ferry.position.distance_to(ticket.position) < 0.56:
        ticket.hide()
        message.text = "Pass ready · E at barrier"
    if not barrier.visible and ferry.position.distance_to($Dock.position) < 0.82:
        message.text = "Ferry home"
        arrived = true
