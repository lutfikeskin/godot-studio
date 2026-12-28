// Standard, independent Godot projects. No Studio dependency on disk.
const harbor = `[gd_scene load_steps=3 format=3]

[ext_resource type="Script" path="res://pilot.gd" id="1"]
[sub_resource type="RectangleShape2D" id="hull"]
size = Vector2(92, 72)

[node name="Bay" type="Node2D"]

[node name="Water" type="Polygon2D" parent="."]
polygon = PackedVector2Array(-800, -600, 1600, -600, 1600, 1100, -800, 1100)
color = Color(0.065, 0.18, 0.245, 1)

[node name="Channel" type="Polygon2D" parent="."]
polygon = PackedVector2Array(-200, 420, 820, -80, 960, -80, -60, 420)
color = Color(0.09, 0.26, 0.32, 1)

[node name="Pilot" type="Area2D" parent="."]
position = Vector2(320, 180)
script = ExtResource("1")
[node name="Hull" type="CollisionShape2D" parent="Pilot"]
shape = SubResource("hull")
[node name="Boat" type="Polygon2D" parent="Pilot"]
polygon = PackedVector2Array(-48, 8, 48, 8, 28, 32, -32, 32)
color = Color(0.97, 0.54, 0.3, 1)
[node name="Sail" type="Polygon2D" parent="Pilot"]
polygon = PackedVector2Array(-30, 3, 8, -44, 8, 3)
color = Color(0.98, 0.93, 0.79, 1)

[node name="HUD" type="CanvasLayer" parent="."]
[node name="Course" type="Label" parent="HUD"]
offset_left = 24.0
offset_top = 18.0
offset_right = 230.0
offset_bottom = 50.0
mouse_filter = 0
text = "01   /   Körfez   ·   Yön tuşları"
`;
const pilot = `extends Area2D

@export var speed: float = 160.0

func _process(delta: float) -> void:
    position += Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down") * speed * delta
`;
const plateau = `[gd_scene load_steps=7 format=3]

[sub_resource type="StandardMaterial3D" id="clay"]
albedo_color = Color(0.98, 0.56, 0.26, 1)

[sub_resource type="StandardMaterial3D" id="sand"]
albedo_color = Color(0.16, 0.48, 0.46, 1)

[sub_resource type="BoxShape3D" id="solid"]
size = Vector3(1.5, 1.5, 1.5)

[sub_resource type="BoxMesh" id="box"]
material = SubResource("clay")
size = Vector3(1.5, 1.5, 1.5)

[sub_resource type="CylinderMesh" id="tile"]
material = SubResource("sand")
top_radius = 3.0
bottom_radius = 2.8
height = 0.45
radial_segments = 8

[sub_resource type="Environment" id="sky"]
background_mode = 1
background_color = Color(0.095, 0.16, 0.235, 1)
ambient_light_source = 2
ambient_light_color = Color(0.55, 0.63, 0.75, 1)

[node name="Plateau" type="Node3D"]
[node name="Sky" type="WorldEnvironment" parent="."]
environment = SubResource("sky")
[node name="Sun" type="DirectionalLight3D" parent="."]
rotation_degrees = Vector3(-52, -26, 0)
shadow_enabled = true
[node name="Camera" type="Camera3D" parent="."]
position = Vector3(0, 3.5, 7)
rotation_degrees = Vector3(-26.565, 0, 0)
current = true
fov = 48.0
[node name="Base" type="MeshInstance3D" parent="."]
position = Vector3(0, -0.975, 0)
mesh = SubResource("tile")
[node name="Block" type="StaticBody3D" parent="."]
rotation_degrees = Vector3(0, 32, 0)
[node name="Body" type="CollisionShape3D" parent="Block"]
shape = SubResource("solid")
[node name="Stone" type="MeshInstance3D" parent="Block"]
mesh = SubResource("box")

[node name="HUD" type="CanvasLayer" parent="."]
[node name="Title" type="Label" parent="HUD"]
offset_left = 24.0
offset_top = 18.0
offset_right = 170.0
offset_bottom = 50.0
mouse_filter = 0
text = "01   /   Plato"
`;

export function starter(name: string, kind: string): Record<string, string> {
	if (!["2d", "3d", "b2", "b3"].includes(kind)) throw Error("2D veya 3D seçin.");
	const files: Record<string, string> = {
		"project.godot": `config_version=5

[application]
config/name=${JSON.stringify(name)}
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.7", "GL Compatibility")

[display]
window/size/viewport_width=640
window/size/viewport_height=360
window/stretch/mode="canvas_items"
window/stretch/aspect="keep"

[rendering]
renderer/rendering_method="gl_compatibility"
`,
		"main.tscn":
			kind === "2d"
				? harbor
				: kind === "3d"
					? plateau
					: `[gd_scene format=3]\n\n[node name="Game" type="${kind === "b2" ? "Node2D" : "Node3D"}"]\n`,
	};
	if (kind === "2d") files["pilot.gd"] = pilot;
	return files;
}
