async function upsertVideo(db, video) {
  if (!video || typeof video.url !== 'string' || typeof video.title !== 'string' || typeof video.platform !== 'string') {
    throw new Error('视频数据无效')
  }
  return db.video.upsert({
    where: { url: video.url },
    create: {
      url: video.url,
      title: video.title,
      platform: video.platform,
      author: typeof video.author === 'string' ? video.author : null,
      duration: typeof video.duration === 'number' ? video.duration : null,
      platformVideoId: video.platformVideoId || null,
      platformContentId: video.platformContentId || null,
    },
    update: {
      title: video.title,
      platform: video.platform,
      author: typeof video.author === 'string' ? video.author : null,
      duration: typeof video.duration === 'number' ? video.duration : null,
      platformVideoId: video.platformVideoId || null,
      platformContentId: video.platformContentId || null,
    },
  })
}

async function saveWorkspace(db, video, transcript) {
  if (
    !transcript ||
    typeof transcript.language !== 'string' ||
    typeof transcript.text !== 'string' ||
    !Array.isArray(transcript.cues)
  ) {
    throw new Error('字幕数据无效')
  }
  const user = await db.localUser.upsert({
    where: { username: 'user' },
    create: { username: 'user' },
    update: {},
  })
  const storedVideo = await upsertVideo(db, video)
  await db.transcript.upsert({
    where: { videoId: storedVideo.id },
    create: {
      videoId: storedVideo.id,
      language: transcript.language,
      text: transcript.text,
      cuesJson: JSON.stringify(transcript.cues),
    },
    update: {
      language: transcript.language,
      text: transcript.text,
      cuesJson: JSON.stringify(transcript.cues),
    },
  })
  await db.videoHighlight.deleteMany({ where: { videoId: storedVideo.id } })
  await db.videoNote.deleteMany({ where: { videoId: storedVideo.id } })
  await db.noteConversation.deleteMany({ where: { videoId: storedVideo.id } })
  await db.workspace.upsert({
    where: { userId: user.id },
    create: { userId: user.id, videoId: storedVideo.id },
    update: { videoId: storedVideo.id },
  })
}

function videoReference(video) {
  return {
    url: video.url,
    title: video.title,
    platform: video.platform,
    ...(video.author ? { author: video.author } : {}),
    ...(video.duration === null ? {} : { duration: video.duration }),
    ...(video.platformVideoId ? { platformVideoId: video.platformVideoId } : {}),
    ...(video.platformContentId ? { platformContentId: video.platformContentId } : {}),
  }
}

async function loadWorkspace(db) {
  const user = await db.localUser.findUnique({
    where: { username: 'user' },
    include: {
      workspace: {
        include: {
          video: {
            include: {
              transcript: true,
              highlights: true,
              note: { include: { keyPoints: true, actionItems: true } },
              conversation: { include: { messages: { orderBy: { sequence: 'asc' } } } },
            },
          },
        },
      },
    },
  })
  const video = user?.workspace?.video
  if (!video?.transcript) return null
  return {
    video: videoReference(video),
    transcript: {
      language: video.transcript.language,
      text: video.transcript.text,
      cues: JSON.parse(video.transcript.cuesJson),
    },
    analysisResult: video.note
      ? {
          highlights: video.highlights.map((item) => ({
            startTime: item.startTime,
            title: item.title,
            description: item.description,
          })),
          note: {
            overview: video.note.overview,
            keyPoints: video.note.keyPoints.map((item) => ({
              text: item.text,
              ...(item.timestamp === null ? {} : { timestamp: item.timestamp }),
            })),
            actionItems: video.note.actionItems.map((item) => item.text),
            summary: video.note.summary,
          },
        }
      : undefined,
    conversation: video.conversation?.messages.map((item) => ({ role: item.role, content: item.content })) || [],
  }
}

module.exports = { saveWorkspace, loadWorkspace, upsertVideo }