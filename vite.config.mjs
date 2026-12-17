import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defineConfig } from 'vite'

async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  return (await Promise.all(entries.map(entry =>
    entry.isDirectory() ? files(join(dir, entry.name)) : join(dir, entry.name)
  ))).flat()
}

export default defineConfig({
  base: './',
  plugins: [{
    name: 'english25k-offline',
    apply: 'build',
    async closeBundle() {
      const paths = (await files('dist')).filter(path => !path.endsWith('sw.js')).sort()
      const digest = createHash('sha256')
      for (const path of paths) digest.update(path).update(await readFile(path))
      const source = await readFile('scripts/sw.js', 'utf8')
      digest.update(source)
      const urls = ['./', ...paths.map(path => './' + path.slice(5).replaceAll('\\', '/'))]
      await writeFile('dist/sw.js', source
        .replace('__VERSION__', JSON.stringify(digest.digest('hex').slice(0, 16)))
        .replace('__OFFLINE_FILES__', JSON.stringify(urls)))
    }
  }]
})

