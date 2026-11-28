/**
 * Validate req[source] against a zod schema and replace it with the parsed
 * (coerced, stripped) value. Usage: validate(schema), validate(schema, 'query')
 */
export const validate = (schema, source = 'body') => (req, res, next) => {
  const parsed = schema.parse(req[source] ?? {});
  if (source === 'query') req.validatedQuery = parsed;
  else req[source] = parsed;
  next();
};
