import { z } from 'zod'

/**
 * Return the same schema with every object in it closed. Zod drops an unknown
 * key without a word, so a misspelt flag would run a command with its default.
 */
export function closeObjects<S extends z.core.$ZodType>(schema: S): S {
  return z.clone(schema, closedDef(schema as unknown as z.core.$ZodTypes) as S['_zod']['def'], { parent: true })
}

function closedDef({ _zod: { def } }: z.core.$ZodTypes): z.core.$ZodTypeDef {
  switch (def.type) {
    case 'object':
      return {
        ...def,
        shape: Object.fromEntries(Object.entries(def.shape).map(([key, field]) => [
          key,
          closeObjects(field),
        ])),
        catchall: def.catchall ?? z.never(),
      } as z.core.$ZodObjectDef
    case 'array':
      return {
        ...def,
        element: closeObjects(def.element),
      } as z.core.$ZodArrayDef
    case 'tuple':
      return {
        ...def,
        items: def.items.map(closeObjects),
        rest: def.rest && closeObjects(def.rest),
      } as z.core.$ZodTupleDef
    case 'record':
      return {
        ...def,
        valueType: closeObjects(def.valueType),
      } as z.core.$ZodRecordDef
    case 'union':
      return {
        ...def,
        options: def.options.map(closeObjects),
      } as z.core.$ZodUnionDef
    case 'optional':
    case 'nullable':
    case 'default':
      return {
        ...def,
        innerType: closeObjects(def.innerType),
      } as z.core.$ZodOptionalDef
    case 'pipe':
      return {
        ...def,
        in: closeObjects(def.in),
        out: closeObjects(def.out),
      } as z.core.$ZodPipeDef
    case 'string':
    case 'number':
    case 'boolean':
    case 'enum':
    case 'literal':
    case 'transform':
    case 'unknown':
      return def
    default:
      // Not a silent pass: an object inside a type that this does not open would stay loose.
      throw new TypeError(`A command input cannot use z.${def.type}(). Teach closeObjects to open it first.`)
  }
}
