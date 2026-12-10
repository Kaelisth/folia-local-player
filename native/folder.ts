import { Capacitor, registerPlugin } from '@capacitor/core'

interface DocumentFile {
  uri: string
  name: string
  path: string
  type?: string
}

const directoryPicker = registerPlugin<{
  pick(): Promise<{ files: DocumentFile[] }>
}>('DirectoryPicker')

// A browser must open its picker inside the original trusted click event.
export async function chooseMusicFolder(
  browserInput: HTMLInputElement | null,
  importSelection: (files: File[]) => Promise<void>,
): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') {
    browserInput?.click()
    return
  }
  const selection = await directoryPicker.pick()
  const files: File[] = []
  for (const entry of selection.files) {
    const response = await fetch(Capacitor.convertFileSrc(entry.uri))
    if (!response.ok) throw new Error('Could not read ' + entry.name)
    const bytes = await response.blob()
    const file = new File([bytes], entry.name, {
      type: entry.type || bytes.type,
    })
    Object.defineProperty(file, 'webkitRelativePath', { value: entry.path })
    files.push(file)
  }
  if (files.length) await importSelection(files)
}
