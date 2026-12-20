const fs = require('node:fs')
const path = require('node:path')
const build = require('esbuild').buildSync({
 absWorkingDir: process.cwd(),entryPoints: [path.join(__dirname,'center.jsx')],write:false,
 outdir:'out', bundle:true, minify:true, jsx:'automatic', alias:{'@':path.resolve('src')},
 define:{'process.env.NODE_ENV':'"production"'},loader:{'.woff2':'dataurl'},legalComments:'inline'
})
const js = build.outputFiles.find(f=>f.path.endsWith('.js')).text
const css = build.outputFiles.find(f=>f.path.endsWith('.css')).text
const license = fs.readFileSync(path.join(__dirname,'../geist-LICENSE.txt'),'utf8')
const html = '<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>任务 · AI Bot 交互原型</title><style>'+css+'</style><body><div id="root"></div><script>'+js.replace(/<\/script/ig,'<\\/script')+'</script><!--'+license+'--></body></html>'
fs.writeFileSync(path.join(__dirname,'index.html'),html)
