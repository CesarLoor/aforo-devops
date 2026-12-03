import { describe, beforeAll, afterAll, it, expect } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { Persona } from './entities/persona.entity.js';
import { PersonaService } from './persona.service.js';

// Integración real: PersonaService + TypeORM + PostgreSQL de pruebas (puerto 5435)
describe('PersonaService (integración PostgreSQL)', () => {
  let module: TestingModule;
  let service: PersonaService;
  let db: DataSource;

  beforeAll(async () => {
    const password = process.env.DB_TEST_PASSWORD;
    if (!password) throw new Error('Falta la variable DB_TEST_PASSWORD');

    module = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: 'localhost',
          port: 5435,
          username: 'biblioteca_test',
          password,
          database: 'biblioteca_test_db',
          entities: [Persona],
          synchronize: false,
        }),
        TypeOrmModule.forFeature([Persona]),
      ],
      providers: [PersonaService],
    }).compile();

    service = module.get(PersonaService);
    db = module.get(DataSource);

    // Mismo esquema que producción (4 tablas y sus FK), recreado en cada ejecución.
    // El dump vacía search_path para su sesión; se restaura al final.
    const esquema = readFileSync(
      join(import.meta.dirname, '../../../database/01_schema.sql'),
      'utf8',
    );
    await db.query(
      `DROP SCHEMA public CASCADE; CREATE SCHEMA public;
       ${esquema}
       SET search_path TO public;`,
    );
  });

  afterAll(async () => {
    await module?.close();
  });

  const dto = {
    nombres: 'Ana',
    apellidos: 'Perez',
    identificacion: 'INT-001',
    correo: 'ana.int@example.com',
    telefono: '0991234567',
  };

  it('I01: crea, consulta, actualiza y elimina una persona', async () => {
    const creada = await service.create(dto);
    expect(creada.id_persona).toBeDefined();
    expect(creada.estado).toBe(true);

    const leida = await service.findOne(creada.id_persona);
    expect(leida.identificacion).toBe('INT-001');

    const actualizada = await service.update(creada.id_persona, {
      telefono: '0990000000',
    });
    expect(actualizada.telefono).toBe('0990000000');

    await service.remove(creada.id_persona);
    await expect(service.findOne(creada.id_persona)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('I02: la identificación duplicada devuelve 409 (restricción UNIQUE real)', async () => {
    await service.create({ ...dto, identificacion: 'INT-002' });
    await expect(
      service.create({ ...dto, identificacion: 'INT-002' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('I03: no elimina una persona con cuenta de usuario (FK real)', async () => {
    const persona = await service.create({ ...dto, identificacion: 'INT-003' });
    await db.query(
      `INSERT INTO usuario (id_persona, username, password_hash) VALUES ($1, 'ana.int', 'hash')`,
      [persona.id_persona],
    );

    await expect(service.remove(persona.id_persona)).rejects.toThrow(
      'La persona tiene una cuenta de usuario asociada',
    );
    // La persona sigue existiendo
    await expect(service.findOne(persona.id_persona)).resolves.toBeDefined();
  });
});
