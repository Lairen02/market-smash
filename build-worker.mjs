import fs from 'node:fs'
const html = fs.readFileSync('index.html','utf8')
const worker = fs.readFileSync('worker.mjs','utf8')
fs.mkdirSync('dist/server',{recursive:true})
fs.writeFileSync('dist/server/index.js',worker+'\nconst HTML='+JSON.stringify(html))
