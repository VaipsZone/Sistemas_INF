-- -------------------------------------------------------
-- Project Name: TastyApp Database
-- Database engine: MySQL
-- Purpose: Schema used by Better Auth and the application
-- -------------------------------------------------------

-- Better Auth user records and application roles.
CREATE TABLE IF NOT EXISTS `user` (
  `id` varchar(36) NOT NULL,
  `name` varchar(255) NOT NULL,
  `email` varchar(255) NOT NULL,
  `emailVerified` tinyint(1) NOT NULL DEFAULT 0,
  `image` text,
  `createdAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `role` varchar(50) NOT NULL DEFAULT 'encargado',
  CONSTRAINT `user_role_check` CHECK (`role` IN ('administrativo', 'encargado', 'enfermeria', 'tutor', 'client', 'admin', 'adminTasty', 'adminBetterAuth')),
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_email_unique` (`email`)
) ENGINE=InnoDB;

-- Active Better Auth sessions.
CREATE TABLE IF NOT EXISTS `session` (
  `id` varchar(36) NOT NULL,
  `expiresAt` timestamp(3) NOT NULL,
  `token` varchar(255) NOT NULL,
  `createdAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` timestamp(3) NOT NULL,
  `ipAddress` text,
  `userAgent` text,
  `userId` varchar(36) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `session_token_unique` (`token`),
  KEY `session_user_id_idx` (`userId`),
  CONSTRAINT `session_user_id_fk`
    FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Password and provider accounts managed by Better Auth.
CREATE TABLE IF NOT EXISTS `account` (
  `id` varchar(36) NOT NULL,
  `accountId` text NOT NULL,
  `providerId` text NOT NULL,
  `userId` varchar(36) NOT NULL,
  `accessToken` text,
  `refreshToken` text,
  `idToken` text,
  `accessTokenExpiresAt` timestamp(3),
  `refreshTokenExpiresAt` timestamp(3),
  `scope` text,
  `password` text,
  `createdAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` timestamp(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `account_user_id_idx` (`userId`),
  CONSTRAINT `account_user_id_fk`
    FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Email verification and password reset tokens.
CREATE TABLE IF NOT EXISTS `verification` (
  `id` varchar(36) NOT NULL,
  `identifier` varchar(255) NOT NULL,
  `value` text NOT NULL,
  `expiresAt` timestamp(3) NOT NULL,
  `createdAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `verification_identifier_idx` (`identifier`)
) ENGINE=InnoDB;

-- Tabla de Familias

CREATE TABLE IF NOT EXISTS `familia` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(255) NOT NULL,
  `contador_ids` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `familia_nombre_unique` (`nombre`)
) ENGINE=InnoDB;

-- Catálogo de los cuatro grupos del Sprint 2.
CREATE TABLE IF NOT EXISTS `grupos` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `clave` VARCHAR(10) NOT NULL,
  `nombre` VARCHAR(100) NOT NULL,
  `edad_min_meses` INT NOT NULL,
  `edad_max_meses` INT NOT NULL,
  `encargado_user_id` VARCHAR(36) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `grupo_clave_unique` (`clave`),
  UNIQUE KEY `grupo_encargado_unique` (`encargado_user_id`),
  CONSTRAINT `grupo_encargado_fk`
    FOREIGN KEY (`encargado_user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

INSERT INTO `grupos` (`clave`, `nombre`, `edad_min_meses`, `edad_max_meses`)
VALUES
  ('1m-1a', 'Lactantes (1 mes a 1 año)', 0, 11),
  ('1a-2a', 'Maternal 1 (1 a 2 años)', 12, 23),
  ('2a-3a', 'Maternal 2 (2 a 3 años)', 24, 35),
  ('3a-4a', 'Prekínder (3 a 4 años)', 36, 47)
ON DUPLICATE KEY UPDATE
  `nombre` = VALUES(`nombre`),
  `edad_min_meses` = VALUES(`edad_min_meses`),
  `edad_max_meses` = VALUES(`edad_max_meses`);

CREATE TABLE IF NOT EXISTS `menor` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(255) NOT NULL,
  `apellido_pat` VARCHAR(255) NOT NULL,
  `apellido_mat` VARCHAR(255) NOT NULL,
  `curp` VARCHAR(18) NOT NULL,
  `fecha_nacimiento` DATE NOT NULL,
  `familia_id` INT NOT NULL,
  `estado` TINYINT NOT NULL DEFAULT 1 CHECK(`estado` IN (0, 1, 2)),
  `id_gratuito` BOOLEAN NOT NULL DEFAULT TRUE,
  `grupo_id` INT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `menor_curp_unique` (`curp`),
  KEY `menor_grupo_idx` (`grupo_id`),
  FOREIGN KEY (`familia_id`) REFERENCES `familia`(`id`) ON DELETE CASCADE,
  CONSTRAINT `menor_grupo_fk`
    FOREIGN KEY (`grupo_id`) REFERENCES `grupos`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `tutores` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(255) NOT NULL,
  `apellido_pat` VARCHAR(255) NOT NULL,
  `apellido_mat` VARCHAR(255) NOT NULL,
  `curp` VARCHAR(18) NOT NULL,
  `telefono` VARCHAR(20) NOT NULL,
  `email` VARCHAR(255) NOT NULL,
  `user_id` VARCHAR(36) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `tutor_curp_unique` (`curp`),
  UNIQUE KEY `tutor_user_unique` (`user_id`),
  CONSTRAINT `tutor_user_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `menor_tutor` (
  `menor_id` INT NOT NULL,
  `tutor_id` INT NOT NULL,
  `tipo_parentesco` VARCHAR(30) NOT NULL,
  `es_principal` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`menor_id`, `tutor_id`),
  CONSTRAINT `menor_tutor_parentesco_check`
    CHECK (`tipo_parentesco` IN ('padre', 'madre', 'tutor_principal', 'tutor_adicional', 'otro')),
  FOREIGN KEY (`menor_id`) REFERENCES `menor`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`tutor_id`) REFERENCES `tutores`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `autorizaciones_recoleccion` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `menor_id` INT NOT NULL,
  `tutor_id` INT NOT NULL,
  `fecha_autorizacion` DATE NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `autorizacion_menor_fecha_unique` (`menor_id`, `fecha_autorizacion`),
  FOREIGN KEY (`menor_id`) REFERENCES `menor`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`tutor_id`) REFERENCES `tutores`(`id`) ON DELETE CASCADE,
  CONSTRAINT `autorizacion_menor_tutor_fk`
    FOREIGN KEY (`menor_id`, `tutor_id`)
    REFERENCES `menor_tutor` (`menor_id`, `tutor_id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `intentos_recoleccion` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `menor_id` INT NOT NULL,
  `tutor_id` INT NULL,
  `fecha_intento` DATE NOT NULL,
  `motivo` VARCHAR(255) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  FOREIGN KEY (`menor_id`) REFERENCES `menor`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`tutor_id`) REFERENCES `tutores`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Historial de bajas y reinscripciones. Nunca se elimina al menor.
CREATE TABLE IF NOT EXISTS `historial_estatus_menor` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `menor_id` INT NOT NULL,
  `estado_anterior` TINYINT NOT NULL,
  `estado_nuevo` TINYINT NOT NULL,
  `motivo` VARCHAR(255) NOT NULL,
  `usuario_id` VARCHAR(36) NULL,
  `fecha` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `historial_menor_idx` (`menor_id`),
  FOREIGN KEY (`menor_id`) REFERENCES `menor`(`id`) ON DELETE CASCADE,
  FOREIGN KEY (`usuario_id`) REFERENCES `user`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB;