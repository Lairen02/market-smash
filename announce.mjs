import fs from 'node:fs'
const [version,title,body]=process.argv.slice(2)
if(!version||!title||!body||/[<>&]/.test(version+title+body))throw Error('請提供版本、標題與純文字說明')
const file=new URL('./index.html',import.meta.url)
const html=fs.readFileSync(file,'utf8')
const marker='const releases=['
const list=html.split(marker)[1].split("]"+String.fromCharCode(10)+"$('versions')")[0]
if(list.includes(JSON.stringify(version))||list.includes("'"+version+"'"))throw Error('版本已存在')
fs.writeFileSync(file,html.replace(marker,()=>marker+String.fromCharCode(10)+' '+JSON.stringify([version,title,body])+','))
