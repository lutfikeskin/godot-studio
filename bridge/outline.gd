# Branches are read by ordinal, never by copying get_children() for a wide
# parent. The search catalog holds only instance IDs. Run and revision scope
# every cursor; restart the cursor rather than joining two different trees.
extends RefCounted

const PAGE := 48
const INDEX_CAP := 20000
const MAX_DEPTH := 128
const Probe = preload("res://__studio/scene_probe.gd")

var scene: Node
var revision := 0
var sequence := 0
var pending := {}
var dirty := {}
var reset := false
var drop_paths := []
var catalog := PackedInt64Array()
var instances := {}
var cursor: Node
var total := -1
var requested := false
var sent := 0
var indexed := false

func changed(node: Node) -> void:
    if is_instance_valid(scene) and is_instance_valid(node) and node.is_inside_tree() and (node == scene or scene.is_ancestor_of(node)):
        if dirty.size()<=4:
            dirty[node.get_instance_id()] = node

func renamed(node: Node) -> void:
    if is_instance_valid(node) and node != scene:
        changed(node.get_parent())

func watch(node: Node) -> void:
    var on_change := changed.bind(node)
    if not node.child_order_changed.is_connected(on_change):
        node.child_order_changed.connect(on_change)

func remember(n: Node, known: Dictionary) -> void:
    var id := str(n.get_instance_id())
    if pending.has(id):
        return
    var path := str(n.get_path())
    var layer := "ui" if n is Control else ("2d" if n is Node2D else ("3d" if n is Node3D else "other"))
    known[id] = path
    pending[id] = [id,path,n.get_class(),Probe._script(n),layer,n.get_index() if n!=scene else 0,n.get_child_count()]

func page(n: Node, offset: int, known: Dictionary) -> void:
    watch(n)
    remember(n,known)
    for i in range(offset,mini(offset+PAGE,n.get_child_count())):
        remember(n.get_child(i),known)

func focus(n: Node, known: Dictionary) -> bool:
    var walk := n
    # Validate the whole trail before publishing any rows. A physics hit
    # can also be a public descendant of a private engine node.
    var trail: Array[Node] = []
    while walk!=scene:
        if trail.size()>=MAX_DEPTH or not is_instance_valid(walk):
            return false
        var parent := walk.get_parent()
        if not parent or Probe._internal_child(walk,parent):
            return false
        trail.append(walk)
        walk = parent
    for node in trail:
        remember(node,known)
    remember(scene,known)
    if n!=scene:
        var parent := n.get_parent()
        page(parent,clampi(n.get_index()-24,0,maxi(0,parent.get_child_count()-PAGE)),known)
    page(n,0,known)
    return true

func restart(root: Node, known: Dictionary, force: bool) -> void:
    scene = root
    revision += 1
    pending.clear()
    drop_paths.clear()
    reset = force or dirty.is_empty() or dirty.size()>4 or dirty.has(root.get_instance_id())
    if not reset:
        for n in dirty.values():
            if not is_instance_valid(n) or not n.is_inside_tree() or not root.is_ancestor_of(n) or known.get(str(n.get_instance_id()))!=str(n.get_path()):
                reset = true
                break
    if reset:
        known.clear()
        page(root,0,known)
    else:
        for n in dirty.values():
            drop_paths.append(str(n.get_path()))
            page(n,0,known)
    dirty.clear()
    catalog = PackedInt64Array()
    instances.clear()
    cursor = root
    total = -1
    scan(64)
    _reset_search(known)

# set_script() on an unseen node doesn't signal a structural change. On
# return to Inspect keep the native IDs and cursor, but retire any completed
# or in-flight search. Large catalogs are only serialized on renewed demand.
func refresh_scripts(known: Dictionary) -> void:
    if not indexed and not requested:
        return
    revision += 1
    reset = true
    known.clear()
    page(scene,0,known)
    _reset_search(known)

func _reset_search(known: Dictionary) -> void:
    sent = 0
    requested = false
    indexed = false
    if total>=0 and total<=64:
        for id in catalog:
            remember(instance_from_id(id),known)
        indexed = true

# Advance in native child order with a bounded stack footprint. This runs
# outside the input handler, even when the game is paused.
func scan(limit: int = 240) -> void:
    var until := Time.get_ticks_usec()+1000
    for i in limit:
        if not is_instance_valid(cursor):
            break
        if catalog.size()>=INDEX_CAP:
            total = -2
            cursor = null
            return
        var id := cursor.get_instance_id()
        catalog.append(id)
        if not cursor.scene_file_path.is_empty():
            var key := cursor.scene_file_path
            if not instances.has(key):
                instances[key] = []
            instances[key].append(id)
        if cursor.get_child_count()>0:
            cursor = cursor.get_child(0)
        else:
            while cursor!=scene:
                var parent := cursor.get_parent()
                var next := cursor.get_index()+1
                if next<parent.get_child_count():
                    cursor = parent.get_child(next)
                    break
                cursor = parent
            if cursor==scene:
                cursor = null
                total = catalog.size()
                break
        if i%8==7 and Time.get_ticks_usec()>=until:
            break

func advance(known: Dictionary) -> String:
    var scanning := total==-1
    if scanning:
        scan()
    if requested and not indexed:
        var until := Time.get_ticks_usec()+1100
        for i in range(sent,mini(sent+128,catalog.size())):
            var node := instance_from_id(catalog[i]) as Node
            if not is_instance_valid(node) or not node.is_inside_tree():
                return "invalid"
            remember(node,known)
            sent += 1
            if i%8==7 and Time.get_ticks_usec()>=until:
                break
        if sent==catalog.size() and total!=-1:
            indexed = true
            requested = false
            return "end"
        if not pending.is_empty():
            return "chunk"
    if scanning and total!=-1:
        return "count"
    return ""

func envelope(kind:String) -> Dictionary:
    sequence+=1
    var result := {"seq":sequence,"rev":revision,"kind":kind,"reset":reset,
        "prune":drop_paths.duplicate(),"rows":pending.values(),"total":total,"indexed":indexed}
    pending.clear()
    reset = false
    drop_paths.clear()
    return result

# Resolve shared-scene counterparts from the current instance roots, not
# from the slice that happens to be visible. Bound work even in a crowd.
func peers(info:Dictionary, family:Dictionary) -> Dictionary:
    var result: Array[Node] = []
    if info.runtimeOnly or info.scene.is_empty():
        return {"nodes":result,"partial":false}
    var roots: Array = instances.get(info.scene,[])
    for i in mini(roots.size(),64):
        var root := instance_from_id(roots[i]) as Node
        if not is_instance_valid(root) or str(root.get_path())==info.instance_root:
            continue
        var other := root.get_node_or_null(NodePath(info.within_scene))
        if not other or family.has(str(other.get_instance_id())) or not Probe._belongs(scene,other):
            continue
        var check := Probe.describe(scene,other)
        if check.scene==info.scene and check.within_scene==info.within_scene and check.instance_root!=info.instance_root:
            result.append(other)
            if result.size()==5:
                break
    return {"nodes":result.slice(0,4),"partial":total<0 or roots.size()>64 or result.size()>4}
