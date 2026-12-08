import {
  describe,
  beforeAll,
  beforeEach,
  afterAll,
  it,
  expect,
} from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource, Repository } from 'typeorm';
import { CreateRolDto } from './dto/create-rol.dto.js';
import { Rol } from './entities/rol.entity.js';
import { RolService } from './rol.service.js';

// Integración real: RolService + TypeORM + PostgreSQL de pruebas (puerto 5435)
describe('RolService - Integracion', () => {
  let modulo: TestingModule;
  let service: RolService;
  let repo: Repository<Rol>;
  let db: DataSource;

  const ejemplo = (): CreateRolDto => ({
    nombre: 'BIBLIOTECARIO',
    descripcion: 'Gestiona préstamos',
    estado: true,
  });

  beforeAll(async () => {
    const password = process.env.DB_TEST_PASSWORD;
    if (!password) throw new Error('Falta DB_TEST_PASSWORD');

    modulo = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: '127.0.0.1',
          port: 5435,
          username: 'biblioteca_test',
          password,
          database: 'biblioteca_test_db',
          entities: [Rol],
          synchronize: false,
          retryAttempts: 1,
        }),
        TypeOrmModule.forFeature([Rol]),
      ],
      providers: [RolService],
    }).compile();

    service = modulo.get(RolService);
    repo = modulo.get<Repository<Rol>>(getRepositoryToken(Rol));
    db = modulo.get(DataSource);

    // Mismo esquema que producción, recreado en cada ejecución (ver persona.integration.spec.ts)
    const esquema = readFileSync(
      join(import.meta.dirname, '../../../database/01_schema.sql'),
      'utf8',
    );
    await db.query(
      `DROP SCHEMA public CASCADE; CREATE SCHEMA public;
       ${esquema}
       SET search_path TO public;`,
    );
  }, 30000);

  beforeEach(async () => {
    await db.query('TRUNCATE rol, persona, usuario, usuario_rol CASCADE');
  });

  afterAll(async () => {
    await modulo?.close();
  });

  it('I01: guarda un rol en PostgreSQL', async () => {
    const dto = ejemplo();
    const resultado = await service.create(dto);
    const guardado = await repo.findOneBy({ id_rol: resultado.id_rol });

    expect(resultado.id_rol).toBeDefined();
    expect(guardado).toMatchObject(dto);
    expect(await repo.count()).toBe(1);
  });

  it('I02: error por nombre duplicado', async () => {
    await service.create(ejemplo());

    await expect(
      service.create({ ...ejemplo(), descripcion: 'Otra' }),
    ).rejects.toThrow(new ConflictException('Ya existe un rol con ese nombre'));
    expect(await repo.count()).toBe(1);
  });

  it('I03: actualiza y elimina un rol', async () => {
    const { id_rol } = await service.create(ejemplo());

    const actualizado = await service.update(id_rol, {
      descripcion: 'Atiende el mostrador',
    });
    expect(actualizado.descripcion).toBe('Atiende el mostrador');

    await service.remove(id_rol);
    await expect(service.findOne(id_rol)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await repo.count()).toBe(0);
  });

  // I04: la FK usuario_rol -> rol impide borrar (23503 traducido a 409)
  it('I04: no elimina un rol asignado a un usuario', async () => {
    const { id_rol } = await service.create(ejemplo());
    await db.query(
      `WITH p AS (
         INSERT INTO persona (nombres, apellidos, identificacion, correo)
         VALUES ('Ana', 'Perez', '1712345678', 'ana@example.com') RETURNING id_persona
       ), u AS (
         INSERT INTO usuario (id_persona, username, password_hash)
         SELECT id_persona, 'ana', 'hash' FROM p RETURNING id_usuario
       )
       INSERT INTO usuario_rol (id_usuario, id_rol) SELECT id_usuario, $1 FROM u`,
      [id_rol],
    );

    await expect(service.remove(id_rol)).rejects.toThrow(
      new ConflictException('El rol está asignado a uno o más usuarios'),
    );
    expect(await repo.count()).toBe(1);
  });
});
