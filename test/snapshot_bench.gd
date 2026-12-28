extends SceneTree
class Sample:
    extends "res://__studio/lens.gd"
    var size:int
    func _ready() -> void:
        set_physics_process(false)
        set_process(false)
    func emit(packet: Dictionary) -> void:
        size = JSON.stringify(packet).length()
func _initialize()->void:
    call_deferred("start")
func start()->void:
    var lens := Sample.new()
    root.add_child(lens)
    var node := Node2D.new()
    root.add_child(node)
    current_scene = node
    lens.current = node
    lens.run = "test:1"
    for limit in [100,1000,2000]:
        while node.get_child_count() + 1 < limit:
            var child := Node2D.new()
            child.name = "Test"+str(node.get_child_count())
            node.add_child(child)
        var times := []
        lens.publish()
        for i in 9:
            var t := Time.get_ticks_usec()
            lens.publish()
            times.append((Time.get_ticks_usec()-t)/1000.0)
        times.sort()
        print("size=",limit," json=",lens.size," median_ms=",times[4]," max_ms=",times[8])
    quit()
