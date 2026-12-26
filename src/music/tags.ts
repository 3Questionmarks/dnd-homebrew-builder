/** What an uploaded song says about itself. Empty when it says nothing, or can't be read. The reader is only loaded when it's needed. */
export async function readTags(file: Blob): Promise<{ title?: string; artist?: string; album?: string }> {
  try {
    const { parseBlob } = await import('music-metadata'), { common } = await parseBlob(file, { skipCovers: true, duration: false })
    const tidy = (s?: string) => s?.replaceAll('\0', '').trim().slice(0, 200) || undefined
    return { title: tidy(common.title), artist: tidy(common.artist ?? common.albumArtist), album: tidy(common.album) }
  } catch { return {} }
}
