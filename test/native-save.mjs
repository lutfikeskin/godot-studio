import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {dirname, isAbsolute, join} from "node:path";
import {realpathSync} from "node:fs";

// Only the generated Bay fixture. Use the real desktop editor binary,
// without a display, speakers, user's settings, or a real game. The
// ResourceSaver step is a separate native command, not a UI simulation.
export function saveOutside(dir,folder){
	const main=join(folder,"main.tscn");
	assert.match(readFileSync(main,"utf8"),/position = Vector2\(320, 180\)/);
	const executable=process.env.GODOT_BIN??(process.platform==="win32"?"C:/Program Files (x86)/Godot/Godot 4.7.exe":process.platform==="darwin"?"/Applications/Godot.app/Contents/MacOS/Godot":"/usr/bin/godot");
	const home=join(dir,"Editor");
	mkdirSync(home);
	assert(isAbsolute(executable),"Use a trusted absolute GODOT_BIN");
    const install=dirname(realpathSync(executable));
    for(const name of ["_sc_","._sc_"])assert(!existsSync(join(install,name)),"Use a non-portable test editor");
    const env={};
    for(const key of ["SystemRoot","WINDIR","LANG","LC_ALL"])if(process.env[key])env[key]=process.env[key];
    if(env.SystemRoot)env.PATH=join(env.SystemRoot,"System32");
    env.NODE_V8_COVERAGE=undefined;
	for(const key of ["TEMP","TMP","TMPDIR","HOME","APPDATA","LOCALAPPDATA","USERPROFILE","XDG_CONFIG_HOME","XDG_DATA_HOME","XDG_CACHE_HOME","XDG_STATE_HOME"])env[key]=home;
	function run(name,args){
		const result=spawnSync(executable,["--headless","--audio-driver","Dummy","--path",folder,"--log-file",join(home,name+".log"),...args],{env,windowsHide:true,timeout:45000,encoding:"utf8"});
		assert.equal(result.status,0,result.error?.message||name);
		const log=result.stderr+result.stdout;
		assert.doesNotMatch(log,/SCRIPT ERROR|Parse Error|ERROR:/);
		assert.match(log,/Godot Engine v4/);
		return log;
	}
	run("open",["--editor","--recovery-mode","--single-window","--import"]);
	assert(existsSync(join(folder,".godot")),"native editor never imported the selected folder");
	const script=join(dir,"save.gd");
	writeFileSync(script,`extends SceneTree

func _initialize():
	var root = load("res://main.tscn").instantiate()
	root.get_node("Pilot").position.x = 208
	var output = PackedScene.new()
	var error = output.pack(root)
	if error == OK:
		error = ResourceSaver.save(output, "res://main.tscn")
	root.free()
	print("SAVE_RESULT=", error)
	quit(error)
`,{flag:"wx"});
	assert.match(run("save",["--script",script.replaceAll("\\","/")]),/SAVE_RESULT=0/);
	assert.match(readFileSync(main,"utf8"),/position = Vector2\(208, 180\)/);
}
