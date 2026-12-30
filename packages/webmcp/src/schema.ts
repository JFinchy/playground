/** The part of JSON Schema the storefront tools use. */
export interface Schema {
  type: SchemaType | readonly SchemaType[]
  description?: string
  properties?: Record<string, Schema>
  required?: readonly string[]
  additionalProperties?: boolean
  items?: Schema
  minLength?: number
  maxLength?: number
  pattern?: string
  minimum?: number
  maximum?: number
}

export type SchemaType = 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null'

// Not `Object.hasOwn`: web-react compiles this file with an ES2020 library.
const hasOwn = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key)

/**
 * `null` when the value matches, otherwise why it does not. Browsers hand a tool whatever the
 * agent sent without checking it against `inputSchema`, so this is the only check there is.
 */
export function matchesSchema(schema: Schema, value: unknown, path = 'input'): string | null {
  const types = typeof schema.type === 'string' ? [schema.type] : schema.type
  const type = types.find((candidate) => isType(candidate, value))
  if (!type) return `${path} must be of type ${types.join(' or ')}.`

  if (type === 'string') {
    const text = value as string
    if (schema.minLength !== undefined && text.length < schema.minLength)
      return `${path} must be at least ${schema.minLength} characters.`
    if (schema.maxLength !== undefined && text.length > schema.maxLength)
      return `${path} must be at most ${schema.maxLength} characters.`
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(text))
      return `${path} has characters that are not allowed.`
  }

  if (type === 'number' || type === 'integer') {
    const number = value as number
    if (schema.minimum !== undefined && number < schema.minimum) return `${path} must be at least ${schema.minimum}.`
    if (schema.maximum !== undefined && number > schema.maximum) return `${path} must be at most ${schema.maximum}.`
  }

  if (type === 'array' && schema.items) {
    for (const [index, item] of (value as unknown[]).entries()) {
      const error = matchesSchema(schema.items, item, `${path}[${index}]`)
      if (error) return error
    }
  }

  if (type === 'object') {
    const object = value as Record<string, unknown>
    const properties = schema.properties ?? {}
    for (const name of schema.required ?? []) {
      if (!hasOwn(object, name)) return `${path}.${name} is required.`
    }
    for (const [name, property] of Object.entries(object)) {
      // hasOwn, so that "__proto__" or "constructor" never passes as a declared property.
      if (hasOwn(properties, name)) {
        const error = matchesSchema(properties[name], property, `${path}.${name}`)
        if (error) return error
      } else if (schema.additionalProperties === false) {
        return `${path} has an unknown property.`
      }
    }
  }

  return null
}

function isType(type: SchemaType, value: unknown): boolean {
  switch (type) {
    case 'null':
      return value === null
    case 'array':
      return Array.isArray(value)
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value)
    case 'integer':
      return Number.isInteger(value)
    case 'number':
      return Number.isFinite(value)
    default:
      return typeof value === type
  }
}
