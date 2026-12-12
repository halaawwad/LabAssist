# Noor modeling inventory (implementation review)

Source: `frontend/student/src/lib/lab/models.ts`. These are internal TypeScript
functions, not a validated AI-facing API. Values below are scene units unless
stated otherwise; the generated-component contract uses millimetres (20 mm per
scene unit), origin at the bottom centre, X right, Y up, Z front.

| Function | Actual arguments after `b: B` | Geometry / limitations |
| --- | --- | --- |
| `B.box` | `w,h,d,mat,x=0,y=0,z=0,rot?` | Box; y is its bottom, rotations are radians. |
| `B.cyl` | `r,h,mat,x=0,y=0,z=0,seg=24,rTop=r` | Y-axis cylinder or frustum; y is its bottom. |
| `B.cylX`, `B.cylZ` | `r,len,mat,x=0,y=0,z=0,seg=24` | Axis-aligned cylinder; position is its centre. |
| `pcb` | `w,d,color,holes=true,mountingPositions?,thickness=PCB_T,cornerRadius?,exactHoles?` | Rounded rectangular extruded board; exact holes are `{x,z,radius}`. Default holes are invented if enabled without exact positions. |
| `headers` | `def,_top?,geometry?` | Header rows; explicit geometry provides width, height, depth, color, contact vectors, female, linked. `linked` suppresses duplicate male pins. |
| `chip` | `w,d,x=0,z=0,legs=true,color,height=0.07,bottom=PCB_T,markPinOne=true` | Box IC, optional estimated legs and pin-one mark. |
| `usbPort` | `x,z,w=0.45,d=0.5,h=0.32,rotY=0` | Solid metallic box, not a hollow USB opening. |
| `smd` | `x,z,color,width=0.08,height=0.03,depth=0.05,bottom=PCB_T,endCaps=false` | Box with optional metal end caps. |
| `terminal` | `n,x,z,color,geometry?` | Screw terminal; explicit geometry supplies width, height, depth, contacts and linked; openings and screws are approximations. |
| `leadBetween` | `from,to,color,radius=0.025` | Straight cylinder joining two points; not a curved wire. |
| `marking` | `text,width,depth,x,y,z,color,fontSize=56` | Canvas texture on a horizontal plane; requires a DOM. |
| `meshCap` | `radius,x,y,z` | Circular mesh-textured cap with metal rim; requires a DOM for texture. |

`B.add` also accepts an arbitrary Three.js geometry, material, position and
rotation; it is an implementation primitive, not a safe operation to expose
directly to generated input. `printSurface` accepts a JavaScript drawing
callback and must likewise never be exposed as AI-generated code.

The existing `noorBody` and `noorFeature` adapters select builders from
normalized geometry and semantic feature kinds. Curved paths, rings, repeats,
and some openings are currently implemented in those adapters or in
`engineeredModel.ts`, rather than as standalone original Noor functions.
`buildEngineeredModel` also supplies terminal geometry and interaction data.
Existing built-in assemblies in `models.ts`, including `arduinoUno`, `sensor`,
and `referenceActuator`, combine these functions with direct `B` primitives and
Three.js geometry. Their product-specific composition must not become a
product-specific generated-model rule.
