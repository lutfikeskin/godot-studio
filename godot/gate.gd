extends StaticBody3D

var powered := false
var opened := false

func activate() -> void:
    if powered:
        opened = true
