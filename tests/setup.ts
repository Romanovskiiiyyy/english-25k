import { access } from 'node:fs/promises'
import { startBuildServer } from './build-server'

export default async function setup() {
  await access('dist/sw.js')
  const server = await startBuildServer({ port: 4182 })
  return server.close
}
