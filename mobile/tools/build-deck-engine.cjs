const fs = require("fs"),
  path = require("path"),
  esbuild = require("esbuild");
const root = path.resolve(__dirname, ".."),
  web = path.resolve(root, "../frontend/student");
const data = (f) => "data:font/ttf;base64," + fs.readFileSync(f).toString("base64");
(async () => {
  const result = await esbuild.build({
    absWorkingDir: root,
    tsconfigRaw: { compilerOptions: { jsx: "react-jsx", module: "ESNext", target: "ES2022" } },
    stdin: {
      contents: `import{Buffer}from'buffer/';import{importPowerPoint}from'./src/lib/presentationImport';import{exportDeckPdf,exportDeckPptx}from'./src/lib/presentationExport';globalThis.Buffer=Buffer;const send=x=>window.ReactNativeWebView?window.ReactNativeWebView.postMessage(JSON.stringify(x)):parent.postMessage({channel:'labassist-deck',...x},'*');let busy=false;async function run(raw){let r;try{r=typeof raw==='string'?JSON.parse(raw):raw;if(r?.type!=='generate'||busy)return;busy=true;if(r.operation==='import'){const bytes=Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0));const deck=await importPowerPoint(bytes,r.name,{template:!!r.template});send({type:'result',id:r.id,deck});busy=false;}else{const blob=await(r.operation==='pdf'?exportDeckPdf(r.deck):exportDeckPptx(r.deck));const reader=new FileReader;reader.onload=()=>{send({type:'result',id:r.id,data:String(reader.result),extension:r.operation});busy=false;};reader.onerror=()=>{busy=false;send({type:'error',id:r.id,message:'Could not read exported presentation'});};reader.readAsDataURL(blob);}}catch(e){busy=false;send({type:'error',id:r?.id,message:e.message});}}window.addEventListener('message',e=>run(e.data));document.addEventListener('message',e=>run(e.data));send({type:'ready'});`,
      resolveDir: web,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    minify: true,
    jsx: "automatic",
    nodePaths: [path.join(web, "node_modules"), path.join(root, "../node_modules")],
    plugins: [
      {
        name: "fonts",
        setup(build) {
          build.onLoad({ filter: /presentationExport\.tsx$/ }, (args) => ({
            loader: "tsx",
            contents: fs
              .readFileSync(args.path, "utf8")
              .replace(
                "'/report-fonts/amiri-regular.ttf'",
                JSON.stringify(data(path.join(web, "public/report-fonts/amiri-regular.ttf"))),
              )
              .replace(
                "'/report-fonts/amiri-bold.ttf'",
                JSON.stringify(data(path.join(web, "public/report-fonts/amiri-bold.ttf"))),
              ),
          }));
        },
      },
    ],
    define: {
      "import.meta.url": '"https://deck.labassist.local/engine.js"',
      "process.env.NODE_ENV": '"production"',
    },
  });
  const html =
    '<!doctype html><html><head><meta charset="utf-8"></head><body><script>' +
    result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") +
    "</script></body></html>";
  fs.mkdirSync(path.join(root, "assets/engines"), { recursive: true });
  fs.writeFileSync(path.join(root, "assets/engines/deck.html"), html);
  console.log("Presentation file engine bundled");
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
