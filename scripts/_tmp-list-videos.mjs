import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync(`${process.env.APPDATA}/easy-note/easy-note.sqlite`, { readOnly: true })
console.log(db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((row) => row.name).join('\n'))
console.log('--- workspace ---')
console.log(db.prepare('SELECT * FROM Workspace').all())
const current = db.prepare("SELECT cuesJson, length(text) AS n FROM Transcript WHERE videoId = 'cmx7usb14001evrdco0m7os5v'").get()
if (current) {
  const cues = JSON.parse(current.cuesJson)
  console.log('current cues', cues.length, 'chars', current.n)
}
console.log('--- youtube videos ---')
const videos = db.prepare("SELECT id, title, url FROM Video WHERE url LIKE '%youtube.com/watch%'").all()
for (const video of videos) {
  const noteCount = db.prepare('SELECT count(*) AS c FROM VideoNote WHERE videoId = ?').get(video.id).c
  const highlightCount = db.prepare('SELECT count(*) AS c FROM VideoHighlight WHERE videoId = ?').get(video.id).c
  console.log(JSON.stringify({ id: video.id, title: video.title, noteCount, highlightCount, url: video.url }))
}
