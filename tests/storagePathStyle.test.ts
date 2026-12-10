import { afterEach, describe, expect, it, vi } from 'vitest'

/* The S3 client storage.ts builds, recorded, so a test can read how it was configured
   without a bucket to talk to. */
const made = vi.hoisted(() => ({ configs: [] as Record<string, unknown>[], sent: [] as unknown[] }))

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    constructor(config: Record<string, unknown>) {
      made.configs.push(config)
    }
    send(command: unknown): Promise<object> {
      made.sent.push(command)
      return Promise.resolve({})
    }
  },
  PutObjectCommand: class {
    readonly input: Record<string, unknown>
    constructor(input: Record<string, unknown>) {
      this.input = input
    }
  },
}))

async function storageWith(env: Record<string, string>): Promise<typeof import('../server/storage.ts')> {
  vi.resetModules()
  made.configs.length = 0
  made.sent.length = 0
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  return import('../server/storage.ts')
}

const BUCKET_ENV = {
  BUCKET: 'playstack',
  ENDPOINT: 'http://s3.local:9090',
  ACCESS_KEY_ID: 'key',
  SECRET_ACCESS_KEY: 'secret',
}

describe('the bucket client', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('names the bucket as a host by default, as R2 and S3 take it', async () => {
    const storage = await storageWith(BUCKET_ENV)
    await storage.putObject('mark.png', Buffer.from('x'), 'image/png')
    expect(made.configs).toEqual([expect.objectContaining({ endpoint: BUCKET_ENV.ENDPOINT, forcePathStyle: false })])
    expect(made.sent).toEqual([expect.objectContaining({ input: expect.objectContaining({ Bucket: 'playstack' }) })])
  })

  it('puts the bucket in the path when S3_FORCE_PATH_STYLE is on, for MinIO and other self-hosted servers', async () => {
    const storage = await storageWith({ ...BUCKET_ENV, S3_FORCE_PATH_STYLE: 'true' })
    await storage.putObject('mark.png', Buffer.from('x'), 'image/png')
    expect(made.configs).toEqual([expect.objectContaining({ forcePathStyle: true })])
  })
})
