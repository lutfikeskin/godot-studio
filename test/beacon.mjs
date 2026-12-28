// A deterministic model test vector. Only uses the public agent arguments.
const scene=(key,steps)=>({key,mode:"scene",body:JSON.stringify(steps)});
const file=(key,body)=>({key,mode:"file",body});
export const mission=[
 file("pilot.gd",`extends Node2D

func _process(delta: float) -> void:
    var axis := Input.get_axis("ui_left", "ui_right")
    position.x = clampf(position.x + axis * delta * 290.0, 30.0, 600.0)
`),
 scene("pilot.tscn",[
  {op:"add",name:"Pilot",type:"Node2D",script:"pilot.gd"},
  {op:"add",name:"Wings",type:"Polygon2D",parent:".",props:{polygon:"PackedVector2Array(-16, -22, 22, 0, -16, 22, -8, 0)",color:"Color(0.3, 0.88, 0.98, 1)"}}
 ]),
 scene("status.tscn",[
  {op:"add",name:"HUD",type:"CanvasLayer"},
  {op:"add",name:"Status",type:"Label",parent:".",props:{text:'"BEACON   /   Use arrows to reach the signal"',offset_left:"24",offset_top:"16"}}
 ]),
 file("mission.gd",`extends Node2D

var finished := false

func _process(_delta: float) -> void:
    if not finished and $Pilot.position.x >= $Signal.position.x:
        finished = true
        $HUD/Status.text = "BEACON   /   Signal found!"
        $Signal.color = Color(0.2, 1.0, 0.7)
        var marker := Node.new()
        marker.name = "Victory"
        add_child(marker)
`),
 scene("main.tscn",[
  {op:"attach",path:".",script:"mission.gd"},
  {op:"add",name:"Night",type:"Polygon2D",parent:".",props:{polygon:"PackedVector2Array(0, 0, 640, 0, 640, 360, 0, 360)",color:"Color(0.05, 0.11, 0.2, 1)"}},
  {op:"add",name:"Signal",type:"Polygon2D",parent:".",props:{polygon:"PackedVector2Array(0, -40, 22, 0, 0, 40, -22, 0)",position:"Vector2(520, 180)",color:"Color(1, 0.62, 0.27, 1)"}},
  {op:"instance",parent:".",name:"Pilot",scene:"pilot.tscn"},
  {op:"set",path:"Pilot",props:{position:"Vector2(96, 180)"}},
  {op:"instance",parent:".",name:"HUD",scene:"status.tscn"}
 ])
];
export const summary="İşaret ışığına ulaş: yön tuşları, ayrı pilot ve gösterge sahneleri.";
