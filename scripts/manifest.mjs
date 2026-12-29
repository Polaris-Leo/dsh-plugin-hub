import Ajv from 'ajv/dist/2020.js'
import schema from '../schemas/module.schema.json' with { type: 'json' }
import { check, validate } from '../framework/catalog.js'

// JSON Schema checks the source shape. Keep package-level limits, ID length sums
// and tool constraints in the same validator as the installed runtime.
const validateShape = new Ajv({ allErrors: true, strict: true }).compile(schema)

export function checkSource(meta) {
  if (validateShape(meta)) return
  const messages = validateShape.errors.map(({ instancePath, message, params }) =>
    [instancePath || '/', message, params.additionalProperty].filter(Boolean).join(' '),
  )
  throw Error('module.json · ' + [...new Set(messages)].join(' / '))
}

export function marketRow(meta) {
  const c = meta.capabilities
  const input = { ...meta, sha256: '0'.repeat(64) }
  if (c) {
    check(
      meta.type === undefined && (!c.ui || c.ui.entry) && (!c.service || c.service.entry),
      '组合模块请通过 capabilities 声明入口',
    )
    input.type = 'bundle'
    input.capabilities = { ui: !!c.ui, service: !!c.service, tools: c.tools ?? [], skills: c.skills ?? [] }
    for (const key of ['provides', 'consumes']) {
      if (c.service?.[key] !== undefined) input.capabilities[key] = c.service[key]
    }
    if (c.service?.context) input.capabilities.context = true
  }
  return validate({ schema: 2, items: [input] })[0]
}
