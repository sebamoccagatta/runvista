/**
 * El id que propuso el cliente ya está ocupado fuera de lo que el actor puede ver con esta alta. No
 * lleva ningún dato: quien lo recibe no debe saber de quién es ni qué hay ahí (ADR 0012).
 */
export class IdConflictError extends Error {
  constructor() {
    super('The provided id is not available');
    this.name = 'IdConflictError';
  }
}
