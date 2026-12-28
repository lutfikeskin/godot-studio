# Synthetic temporary game only. The runner instruments a COPY of Lens.publish.
# Native and Web run this same program. No OS/disk access or editor code.
extends "res://__studio/lens.gd"

const Piece = preload("res://fixture.gd")
const PAGE := 48
const PREFIX := "study:"
var reps := 25
var workload := ""
var variant := ""
var revision := 0
var event_counts := {}
var inspecting := 0
var serializing := 0
var delivered := 0
var payload_size := 0
var targets: Array[Node] = []
var recorded: Array[Dictionary] = []

func _ready() -> void:
    set_process(false)
    set_physics_process(false)
    call_deferred("start_study")

func start_study() -> void:
    current = get_tree().current_scene
    run = PREFIX + str(current.get_instance_id())
    get_tree().tree_changed.connect(bump)
    get_tree().node_added.connect(track.bind("add"))
    get_tree().node_removed.connect(track.bind("remove"))
    get_tree().node_renamed.connect(track.bind("rename"))
    current.child_order_changed.connect(order)
    var checks := self_check()
    if OS.has_feature("web"):
        transport = JavaScriptBridge.get_interface("StudioTransport")
        callback = JavaScriptBridge.create_callback(request)
        transport.bind(callback)
        transport.bench_ready(JSON.stringify(checks))
        return
    var args = OS.get_cmdline_user_args()
    if args.size() > 0:
        reps = int(args[0])
    print("CHECK ", JSON.stringify(checks))
    for key in ["flat100", "flat2000", "mixed2000", "mixed10000", "flat10000"]:
        setup(key)
        for i in range(-2,reps):
            for mode in methods():
                measure(mode, i)
                if i>=0:
                    recorded.append(result(i))
        print("SAMPLES ", JSON.stringify(recorded,"",false))
        recorded.clear()
    get_tree().quit()

func bump() -> void:
    revision += 1

func order() -> void:
    event_counts.order = event_counts.get("order",0)+1

func track(_node:Node, label:String) -> void:
    event_counts[label] = event_counts.get(label,0)+1

func self_check() -> Dictionary:
    var left := Node2D.new()
    var right := Node2D.new()
    left.name = "Left"
    right.name = "Right"
    current.add_child(left)
    current.add_child(right)
    var child := Node2D.new()
    child.name = "Box"
    left.add_child(child)
    var id := str(child.get_instance_id())
    available[id] = str(child.get_path())
    var ok := resolve_target(id)==child
    var old := revision
    child.global_position.x = 18
    var position_silent := revision==old
    left.name = "Changed"
    var renamed := revision>old and resolve_target(id)==null
    available[id] = str(child.get_path())
    old = revision
    child.reparent(right)
    var moved := revision>old and resolve_target(id)==null
    available[id] = str(child.get_path())
    var orders: int = event_counts.order
    old = revision
    current.move_child(right,0)
    var reordered: bool = revision>old and event_counts.order>orders and current.get_child(0)==right
    child.free()
    var other := Node2D.new()
    other.name = "Box"
    right.add_child(other)
    var replaced: bool = resolve_target(id)==null and str(other.get_path())==available[id]
    left.free()
    right.free()
    available.clear()
    return {"initial":ok,"positionSilent":position_silent,"ancestorRename":renamed,"reparent":moved,"reorder":reordered,"replacement":replaced,"events":event_counts.duplicate()}

func setup(key:String) -> void:
    targets.clear()
    available.clear()
    for child in current.get_children():
        child.free()
    workload = key
    var total := int(key.trim_prefix("flat").trim_prefix("mixed"))
    var parent: Node = current
    var flat := key.begins_with("flat")
    for i in range(total-1):
        var n: Node
        if flat or i%25==0:
            n = Node2D.new()
            parent = current
        elif i%4==0:
            n = Control.new()
            n.size = Vector2(40,18)
            n.mouse_filter = Control.MOUSE_FILTER_IGNORE
        elif i%4==1:
            n = Node3D.new()
            n.position = Vector3(i%9,-2.25,3)
        else:
            n = Node2D.new()
            n.position = Vector2(i%19,5)
        n.name = "Test" + str(i)
        if not flat and i%9==0:
            n.set_script(Piece)
        parent.add_child(n)
        if not flat:
            n.owner = current
        if parent==current and targets.size()<2:
            targets.append(n)
            available[str(n.get_instance_id())] = str(n.get_path())
        if not flat and i%25==0:
            parent=n
    selected=str(targets[0].get_instance_id())

func methods()->Array:
    var result := ["empty","detail","page","jump","quote","burst","index"]
    if not workload.ends_with("10000"):
        result.append_array(["full","noSort","bytes","fullWindow","detailWide"])
    return result

func request(args:Array) -> void:
    var cmd: Dictionary = JSON.parse_string(args[0])
    if cmd.op in ["blur","resume"]:
        return
    if cmd.op=="setup":
        setup(cmd.key)
        transport.report(JSON.stringify({"setup":cmd.key,"methods":methods()}))
    else:
        measure(cmd.op,cmd.i)
        transport.report(JSON.stringify(result(cmd.i)))

func index_all() -> Array:
    var stack:Array[Node]=[current]
    var lines := []
    while not stack.is_empty():
        var n:Node=stack.pop_back()
        var count:=n.get_child_count()
        lines.append([str(n.get_instance_id()), str(n.name), n.get_class(), count])
        for i in range(count-1,-1,-1):
            stack.append(n.get_child(i))
    return lines

func read_page(parent:Node, offset:int=0) -> Dictionary:
    var count:=parent.get_child_count()
    var lines:=[]
    for i in range(offset,mini(offset+PAGE,count)):
        var n:=parent.get_child(i)
        var id:=str(n.get_instance_id())
        var path:=str(n.get_path())
        available[id]=path
        lines.append([id,str(n.name),n.get_class(),n.get_child_count(),path])
    return {"parent":str(parent.get_instance_id()),"offset":offset,"total":count,"lines":lines}

func project_target(with_context:bool) -> Dictionary:
    var n:=resolve_target(selected)
    if not n:
        return {"gone":true}
    var detail:=Probe.describe(current,n)
    var result:Dictionary={"target":detail}
    if with_context:
        result.parent=Probe.describe(current,n.get_parent())
        var children:=[]
        for i in range(mini(n.get_child_count(),12)):
            children.append(Probe.describe(current,n.get_child(i)))
        result.children=children
        result.count=n.get_child_count()
    return result

func wave() -> void:
    # 50 add + 50 remove on a visible branch, then one refresh.
    for i in 50:
        var tmp:=Node2D.new()
        current.add_child(tmp)
        tmp.free()

func measure(mode:String, i:int) -> void:
    variant=mode
    selected=str(targets[i&1].get_instance_id())
    started=Time.get_ticks_usec()
    collected=started
    if mode in ["full","fullWindow","noSort","bytes"]:
        publish()
    else:
        var data:Variant
        match mode:
            "empty":
                data=null
            "detail","detailWide":
                data=project_target(false)
            "jump":
                var n:=targets[i&1]
                data=project_target(false)
                data.page=read_page(n.get_parent(),(n.get_index()/PAGE)*PAGE)
            "quote":
                data=project_target(true)
            "index":
                data=index_all()
            "page":
                data=read_page(current)
            "burst":
                wave()
                data=read_page(current)
        collected=Time.get_ticks_usec()
        emit({"type":mode,"run":run,"revision":revision,"data":data})
    finished=Time.get_ticks_usec()

func emit(packet:Dictionary)->void:
    inspecting=Time.get_ticks_usec()
    if variant=="bytes":
        var packed:=var_to_bytes(packet)
        serializing=Time.get_ticks_usec()
        payload_size=packed.size()
        if transport:
            transport.deliver('{"type":"bytes"}')
    else:
        var body:=JSON.stringify(packet) if variant in ["full","fullWindow"] else JSON.stringify(packet,"",false)
        serializing=Time.get_ticks_usec()
        payload_size=body.length()
        if transport:
            transport.deliver(body)
    delivered=Time.get_ticks_usec()

func result(i:int)->Dictionary:
    return {"key":workload,"op":variant,"i":i,"read":collected-started,
        "map":inspecting-collected,"encode":serializing-inspecting,"handoff":delivered-serializing,
        "cleanup":finished-delivered,"total":finished-started,"size":payload_size}
