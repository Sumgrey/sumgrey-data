#!/usr/bin/env python3
"""Generate demo-data.sql: the data of the demo workbook (a fictitious Spanish online shop).

The tables keep the columns of the original demo so the demo datasets and charts keep working:
orders, managers, plan_managers and geo_polygons. Everything is fictitious: there are no real
brands, shops or people. The output is reproducible (fixed random seed).

    python3 generate_demo_data.py            # writes demo-data.sql next to this file

Province boundaries (provincias.json) come from es-atlas (provinces.json, data of the Instituto
Geografico Nacional, CC BY 4.0), converted to [lat, lon] rings. The Canary Islands, Ceuta and
Melilla are left out: the shop only ships to the peninsula and the Balearic Islands.
"""

import calendar
import json
import math
import os
import random
from datetime import datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
SEED = 20261208
FIRST_MONTH = (2024, 12)
LAST_MONTH = (2026, 11)
CUSTOMERS = 5200

# ---------------------------------------------------------------------------------------------
# Geography: zone, population (thousands) and the main towns of every province:
# (name, lat, lon, population in thousands)

PROVINCES = {
    'A Coruña': ('Norte', 1120, [
        ('A Coruña', 43.3623, -8.4115, 247), ('Santiago de Compostela', 42.8782, -8.5448, 98),
        ('Ferrol', 43.4832, -8.2369, 64)]),
    'Lugo': ('Norte', 326, [('Lugo', 43.0097, -7.5568, 98), ('Monforte de Lemos', 42.5216, -7.5143, 18)]),
    'Ourense': ('Norte', 305, [('Ourense', 42.3358, -7.8639, 104), ('Verín', 41.9413, -7.4383, 14)]),
    'Pontevedra': ('Norte', 944, [
        ('Vigo', 42.2406, -8.7207, 295), ('Pontevedra', 42.4310, -8.6444, 83),
        ('Vilagarcía de Arousa', 42.5960, -8.7640, 37)]),
    'Asturias': ('Norte', 1004, [
        ('Gijón', 43.5322, -5.6611, 268), ('Oviedo', 43.3619, -5.8494, 219), ('Avilés', 43.5547, -5.9248, 76),
        ('Mieres', 43.2500, -5.7667, 37)]),
    'Cantabria': ('Norte', 588, [
        ('Santander', 43.4623, -3.8099, 172), ('Torrelavega', 43.3494, -4.0479, 51),
        ('Castro Urdiales', 43.3846, -3.2207, 33)]),
    'Bizkaia': ('Norte', 1154, [
        ('Bilbao', 43.2630, -2.9350, 345), ('Barakaldo', 43.2956, -2.9973, 101), ('Getxo', 43.3569, -3.0116, 78),
        ('Portugalete', 43.3194, -3.0196, 45), ('Durango', 43.1708, -2.6309, 30)]),
    'Gipuzkoa': ('Norte', 727, [
        ('Donostia / San Sebastián', 43.3183, -1.9812, 188), ('Irun', 43.3390, -1.7896, 62),
        ('Eibar', 43.1843, -2.4713, 27)]),
    'Álava': ('Norte', 335, [('Vitoria-Gasteiz', 42.8467, -2.6727, 255), ('Llodio', 43.1438, -2.9633, 18)]),
    'Navarra': ('Norte', 672, [
        ('Pamplona', 42.8125, -1.6458, 205), ('Tudela', 42.0617, -1.6045, 37), ('Estella', 42.6714, -2.0322, 14)]),
    'La Rioja': ('Norte', 320, [('Logroño', 42.4627, -2.4450, 152), ('Calahorra', 42.3050, -1.9653, 24)]),
    'León': ('Norte', 451, [('León', 42.5987, -5.5671, 122), ('Ponferrada', 42.5499, -6.5983, 64)]),
    'Palencia': ('Norte', 159, [('Palencia', 42.0095, -4.5288, 78)]),
    'Burgos': ('Norte', 357, [
        ('Burgos', 42.3439, -3.6969, 175), ('Miranda de Ebro', 42.6865, -2.9469, 35),
        ('Aranda de Duero', 41.6704, -3.6892, 33)]),
    'Madrid': ('Centro', 7000, [
        ('Madrid', 40.4168, -3.7038, 3330), ('Móstoles', 40.3223, -3.8649, 210),
        ('Alcalá de Henares', 40.4818, -3.3643, 195), ('Fuenlabrada', 40.2842, -3.7942, 193),
        ('Leganés', 40.3272, -3.7635, 190), ('Getafe', 40.3083, -3.7327, 185), ('Alcorcón', 40.3458, -3.8249, 170),
        ('Torrejón de Ardoz', 40.4554, -3.4697, 135), ('Las Rozas de Madrid', 40.4929, -3.8737, 96),
        ('Pozuelo de Alarcón', 40.4350, -3.8136, 87), ('Majadahonda', 40.4735, -3.8718, 72),
        ('Collado Villalba', 40.6350, -4.0050, 64), ('Aranjuez', 40.0311, -3.6025, 60),
        ('San Lorenzo de El Escorial', 40.5914, -4.1474, 18)]),
    'Toledo': ('Centro', 720, [
        ('Toledo', 39.8628, -4.0273, 86), ('Talavera de la Reina', 39.9635, -4.8308, 83),
        ('Illescas', 40.1226, -3.8462, 30)]),
    'Ciudad Real': ('Centro', 492, [
        ('Ciudad Real', 38.9848, -3.9274, 75), ('Puertollano', 38.6871, -4.1073, 47),
        ('Tomelloso', 39.1576, -3.0213, 36)]),
    'Cuenca': ('Centro', 196, [('Cuenca', 40.0704, -2.1374, 54)]),
    'Guadalajara': ('Centro', 270, [('Guadalajara', 40.6330, -3.1669, 88), ('Azuqueca de Henares', 40.5650, -3.2680, 35)]),
    'Albacete': ('Centro', 386, [
        ('Albacete', 38.9943, -1.8585, 174), ('Hellín', 38.5104, -1.7006, 30), ('Villarrobledo', 39.2697, -2.6011, 25)]),
    'Cáceres': ('Centro', 389, [('Cáceres', 39.4753, -6.3724, 96), ('Plasencia', 40.0303, -6.0882, 40)]),
    'Badajoz': ('Centro', 667, [
        ('Badajoz', 38.8794, -6.9707, 150), ('Mérida', 38.9161, -6.3437, 60), ('Don Benito', 38.9566, -5.8617, 38)]),
    'Valladolid': ('Centro', 520, [('Valladolid', 41.6523, -4.7245, 298), ('Medina del Campo', 41.3115, -4.9146, 20)]),
    'Salamanca': ('Centro', 327, [('Salamanca', 40.9701, -5.6635, 144), ('Béjar', 40.3866, -5.7634, 12)]),
    'Zamora': ('Centro', 168, [('Zamora', 41.5034, -5.7467, 60), ('Benavente', 42.0027, -5.6784, 18)]),
    'Ávila': ('Centro', 158, [('Ávila', 40.6565, -4.6818, 58)]),
    'Segovia': ('Centro', 154, [('Segovia', 40.9429, -4.1088, 51)]),
    'Soria': ('Centro', 89, [('Soria', 41.7666, -2.4790, 40)]),
    'Barcelona': ('Este', 5900, [
        ('Barcelona', 41.3874, 2.1686, 1660), ("L'Hospitalet de Llobregat", 41.3597, 2.0997, 265),
        ('Badalona', 41.4500, 2.2474, 223), ('Terrassa', 41.5632, 2.0089, 223), ('Sabadell', 41.5433, 2.1094, 216),
        ('Mataró', 41.5381, 2.4447, 129), ('Sant Cugat del Vallès', 41.4722, 2.0864, 92),
        ('Manresa', 41.7286, 1.8240, 78), ('Vic', 41.9304, 2.2546, 47), ('Sitges', 41.2372, 1.8059, 30)]),
    'Girona': ('Este', 790, [
        ('Girona', 41.9794, 2.8214, 103), ('Figueres', 42.2665, 2.9617, 47), ('Blanes', 41.6741, 2.7929, 40),
        ('Lloret de Mar', 41.6995, 2.8459, 40)]),
    'Lleida': ('Este', 440, [('Lleida', 41.6176, 0.6200, 140), ('Tàrrega', 41.6466, 1.1394, 17)]),
    'Tarragona': ('Este', 840, [
        ('Tarragona', 41.1189, 1.2445, 135), ('Reus', 41.1561, 1.1069, 106), ('Tortosa', 40.8126, 0.5216, 33),
        ('Salou', 41.0763, 1.1416, 28)]),
    'Zaragoza': ('Este', 980, [
        ('Zaragoza', 41.6488, -0.8891, 675), ('Calatayud', 41.3536, -1.6432, 20),
        ('Ejea de los Caballeros', 42.1262, -1.1372, 17)]),
    'Huesca': ('Este', 224, [('Huesca', 42.1401, -0.4089, 53), ('Monzón', 41.9106, 0.1938, 17), ('Jaca', 42.5698, -0.5488, 13)]),
    'Teruel': ('Este', 134, [('Teruel', 40.3456, -1.1065, 36), ('Alcañiz', 41.0505, -0.1336, 16)]),
    'Valencia': ('Este', 2700, [
        ('València', 39.4699, -0.3763, 800), ('Torrent', 39.4371, -0.4655, 84), ('Gandia', 38.9677, -0.1823, 76),
        ('Paterna', 39.5027, -0.4406, 71), ('Sagunt', 39.6797, -0.2784, 68), ('Xàtiva', 38.9902, -0.5186, 29)]),
    'Alicante': ('Este', 1950, [
        ('Alicante', 38.3452, -0.4810, 340), ('Elche', 38.2669, -0.6983, 235), ('Torrevieja', 37.9787, -0.6822, 85),
        ('Benidorm', 38.5411, -0.1225, 71), ('Alcoy', 38.6985, -0.4736, 59), ('Dénia', 38.8408, 0.1057, 43)]),
    'Castellón': ('Este', 590, [
        ('Castellón de la Plana', 39.9864, -0.0513, 175), ('Vila-real', 39.9383, -0.1006, 51),
        ('Vinaròs', 40.4704, 0.4746, 29)]),
    'Murcia': ('Este', 1550, [
        ('Murcia', 37.9922, -1.1307, 465), ('Cartagena', 37.6257, -0.9966, 216), ('Lorca', 37.6772, -1.7006, 97),
        ('Molina de Segura', 38.0545, -1.2075, 73), ('Águilas', 37.4063, -1.5829, 36)]),
    'Baleares': ('Este', 1200, [
        ('Palma', 39.5696, 2.6502, 420), ('Eivissa', 38.9067, 1.4206, 50), ('Manacor', 39.5696, 3.2096, 45),
        ('Inca', 39.7211, 2.9110, 34), ('Maó', 39.8885, 4.2658, 29)]),
    'Sevilla': ('Sur', 1950, [
        ('Sevilla', 37.3891, -5.9845, 685), ('Dos Hermanas', 37.2828, -5.9209, 137),
        ('Alcalá de Guadaíra', 37.3379, -5.8394, 76), ('Utrera', 37.1850, -5.7808, 50), ('Écija', 37.5422, -5.0826, 40)]),
    'Málaga': ('Sur', 1750, [
        ('Málaga', 36.7213, -4.4214, 590), ('Marbella', 36.5101, -4.8825, 150), ('Vélez-Málaga', 36.7808, -4.1001, 83),
        ('Fuengirola', 36.5398, -4.6247, 83), ('Torremolinos', 36.6203, -4.4997, 70), ('Antequera', 37.0193, -4.5612, 41),
        ('Ronda', 36.7462, -5.1612, 34)]),
    'Cádiz': ('Sur', 1250, [
        ('Jerez de la Frontera', 36.6850, -6.1261, 213), ('Algeciras', 36.1408, -5.4562, 123),
        ('Cádiz', 36.5271, -6.2886, 113), ('San Fernando', 36.4659, -6.1983, 95),
        ('El Puerto de Santa María', 36.5939, -6.2330, 89), ('Chiclana de la Frontera', 36.4194, -6.1464, 87)]),
    'Granada': ('Sur', 930, [
        ('Granada', 37.1773, -3.5986, 230), ('Motril', 36.7457, -3.5179, 58), ('Almuñécar', 36.7339, -3.6907, 27),
        ('Guadix', 37.2995, -3.1390, 18)]),
    'Córdoba': ('Sur', 776, [
        ('Córdoba', 37.8882, -4.7794, 320), ('Lucena', 37.4088, -4.4852, 43), ('Puente Genil', 37.3891, -4.7669, 30)]),
    'Almería': ('Sur', 740, [
        ('Almería', 36.8381, -2.4597, 200), ('Roquetas de Mar', 36.7642, -2.6148, 100), ('El Ejido', 36.7764, -2.8146, 84)]),
    'Jaén': ('Sur', 620, [('Jaén', 37.7796, -3.7849, 111), ('Linares', 38.0937, -3.6358, 57), ('Úbeda', 38.0133, -3.3705, 34)]),
    'Huelva': ('Sur', 530, [('Huelva', 37.2614, -6.9447, 142), ('Lepe', 37.2547, -7.2045, 28)]),
}

POPULATION_GROUPS = ['Más de 300.000', 'De 50.000 a 300.000', 'De 10.000 a 50.000', 'Menos de 10.000', 'Otros']


def population_group(thousands):
    if thousands > 300:
        return POPULATION_GROUPS[0]
    if thousands >= 50:
        return POPULATION_GROUPS[1]
    if thousands >= 10:
        return POPULATION_GROUPS[2]
    return POPULATION_GROUPS[3]


# ---------------------------------------------------------------------------------------------
# Catalogue: level 1 -> weight, seasonal; level 2 -> level 3 -> (price range in EUR, max quantity,
# product names). Product names are generic: no real brands.

def sizes(base, items):
    return [f'{base} {item}' for item in items]


CATALOGUE = {
    'Infantil y bebé': (25.0, False, {
        'Alimentación infantil': {
            'Leche infantil': ((14, 32), 3, sizes('Leche de continuación', ['etapa 2, 800 g', 'etapa 3, 800 g', 'sin lactosa, 400 g', 'antiestreñimiento, 800 g']) + sizes('Leche de crecimiento', ['1 L, pack de 6', 'en polvo, 1,2 kg'])),
            'Papillas y cereales': ((3, 9), 4, sizes('Papilla de cereales', ['sin gluten, 300 g', '8 cereales, 500 g', 'con frutas, 500 g', 'con miel, 500 g']) + ['Crema de arroz, 300 g', 'Cereales con galleta, 475 g']),
            'Potitos y purés': ((1, 3), 8, sizes('Potito de', ['pollo con verduras, 250 g', 'ternera con arroz, 250 g', 'merluza con verduras, 200 g', 'frutas variadas, 200 g', 'plátano y manzana, 120 g', 'pera, 120 g'])),
        },
        'Higiene del bebé': {
            'Pañales': ((9, 24), 3, sizes('Pañales', ['talla 1 (2-5 kg), 44 uds.', 'talla 2 (3-6 kg), 66 uds.', 'talla 3 (5-9 kg), 52 uds.', 'talla 4 (9-14 kg), 46 uds.', 'talla 5 (11-16 kg), 40 uds.', 'talla 6 (15+ kg), 36 uds.']) + sizes('Braguitas de aprendizaje', ['talla 5, 36 uds.', 'talla 6, 32 uds.'])),
            'Toallitas': ((2, 9), 5, sizes('Toallitas húmedas', ['sensitive, 80 uds.', 'sin perfume, 4 x 64 uds.', 'con aloe, 72 uds.', 'biodegradables, 3 x 56 uds.'])),
            'Cuidado de la piel del bebé': ((3, 14), 3, ['Crema de pañal, 100 ml', 'Gel-champú suave, 750 ml', 'Aceite corporal para bebé, 300 ml', 'Colonia infantil, 400 ml', 'Leche hidratante para bebé, 400 ml']),
        },
        'Juguetes y juegos': {
            'Juegos de construcción': ((12, 70), 2, sizes('Bloques de construcción', ['120 piezas', '250 piezas', 'granja, 80 piezas', 'ciudad, 320 piezas']) + ['Pista de canicas de 90 piezas', 'Set de ingeniería infantil']),
            'Muñecas y accesorios': ((10, 45), 2, ['Muñeca bebé con biberón', 'Muñeca articulada con vestidos', 'Casa de muñecas de madera', 'Carrito para muñecas', 'Set de cocinita con accesorios']),
            'Juegos de mesa infantiles': ((9, 30), 2, ['Juego de memoria de animales', 'Juego de mesa de preguntas infantil', 'Dominó de colores', 'Juego de pesca magnética', 'Puzle de suelo de 48 piezas']),
            'Juguetes musicales': ((14, 60), 1, ['Piano infantil de 25 teclas', 'Xilófono de madera', 'Micrófono karaoke infantil', 'Tambor de juguete con baquetas']),
        },
        'Paseo y viaje': {
            'Sillas de paseo': ((120, 390), 1, ['Silla de paseo ligera plegable', 'Silla de paseo reclinable con capota', 'Cochecito 3 en 1', 'Silla de paseo gemelar']),
            'Sillas de coche': ((70, 290), 1, ['Silla de coche grupo 0+', 'Silla de coche giratoria 360°', 'Elevador con respaldo', 'Silla de coche i-Size 40-105 cm']),
        },
        'Ropa infantil': {
            'Bodies y pijamas': ((8, 25), 3, sizes('Pack de bodies de algodón', ['0-3 meses', '3-6 meses', '6-12 meses']) + sizes('Pijama infantil', ['de invierno, 2 años', 'de verano, 4 años'])),
        },
    }),
    'Belleza': (16.0, False, {
        'Cuidado facial': {
            'Cremas hidratantes': ((7, 39), 2, sizes('Crema hidratante facial', ['de día SPF 15, 50 ml', 'de noche, 50 ml', 'piel sensible, 50 ml', 'con ácido hialurónico, 50 ml'])),
            'Sérums': ((12, 45), 2, ['Sérum de vitamina C, 30 ml', 'Sérum de retinol, 30 ml', 'Sérum de niacinamida, 30 ml', 'Contorno de ojos, 15 ml']),
            'Limpiadores faciales': ((5, 18), 3, ['Agua micelar, 400 ml', 'Gel limpiador facial, 200 ml', 'Leche desmaquillante, 250 ml', 'Exfoliante facial suave, 75 ml']),
        },
        'Cuidado corporal': {
            'Cremas corporales': ((4, 16), 3, sizes('Loción corporal', ['de avena, 400 ml', 'de karité, 400 ml', 'reafirmante, 250 ml']) + ['Crema de manos, 75 ml']),
            'Geles de ducha': ((2, 7), 4, sizes('Gel de ducha', ['de coco, 750 ml', 'dermoprotector, 1 L', 'de aloe vera, 750 ml', 'para hombre, 500 ml'])),
            'Desodorantes': ((2, 6), 4, sizes('Desodorante', ['en spray, 200 ml', 'roll-on, 50 ml', 'sin aluminio, 75 ml'])),
        },
        'Cuidado del cabello': {
            'Champús': ((3, 12), 3, sizes('Champú', ['anticaspa, 400 ml', 'para cabello rizado, 300 ml', 'sin sulfatos, 300 ml', 'de uso frecuente, 750 ml'])),
            'Mascarillas capilares': ((5, 16), 2, ['Mascarilla nutritiva, 300 ml', 'Mascarilla reparadora, 200 ml', 'Acondicionador sin aclarado, 150 ml']),
            'Tintes': ((4, 11), 2, sizes('Tinte permanente', ['castaño oscuro', 'rubio claro', 'negro', 'caoba'])),
        },
        'Perfumes': {
            'Perfumes de mujer': ((18, 85), 1, sizes('Eau de parfum floral', ['50 ml', '100 ml']) + sizes('Eau de toilette cítrica', ['50 ml', '100 ml'])),
            'Perfumes de hombre': ((18, 80), 1, sizes('Eau de toilette amaderada', ['50 ml', '100 ml']) + ['Eau de parfum intensa, 100 ml']),
        },
        'Maquillaje': {
            'Bases de maquillaje': ((7, 30), 2, sizes('Base de maquillaje fluida', ['tono claro', 'tono medio', 'tono oscuro']) + ['Corrector de ojeras', 'Polvos compactos']),
            'Máscaras de pestañas': ((5, 18), 2, ['Máscara de pestañas volumen', 'Máscara de pestañas waterproof', 'Delineador de ojos negro']),
            'Barras de labios': ((5, 20), 2, sizes('Barra de labios mate', ['rojo', 'nude', 'rosa']) + ['Bálsamo labial con color']),
        },
    }),
    'Hogar': (11.0, False, {
        'Limpieza del hogar': {
            'Detergentes': ((5, 22), 3, sizes('Detergente líquido', ['40 lavados', '80 lavados', 'para ropa oscura, 30 lavados']) + ['Detergente en cápsulas, 52 uds.']),
            'Suavizantes': ((2, 8), 3, sizes('Suavizante concentrado', ['72 lavados', 'aroma fresco, 60 lavados'])),
            'Lavavajillas': ((3, 16), 3, ['Pastillas de lavavajillas todo en 1, 60 uds.', 'Lavavajillas a mano, 1,5 L', 'Sal para lavavajillas, 2 kg', 'Abrillantador, 500 ml']),
            'Limpiadores multiusos': ((2, 7), 4, ['Limpiador multiusos en spray, 750 ml', 'Limpiacristales, 750 ml', 'Friegasuelos, 1,5 L', 'Bayetas de microfibra, 6 uds.']),
        },
        'Textil hogar': {
            'Ropa de cama': ((15, 60), 2, sizes('Juego de sábanas de algodón', ['cama de 90', 'cama de 135', 'cama de 150']) + sizes('Edredón nórdico', ['cama de 135', 'cama de 150']) + ['Almohada viscoelástica']),
            'Toallas': ((8, 30), 2, ['Juego de 3 toallas de algodón', 'Toalla de baño grande', 'Toalla de playa de microfibra']),
        },
        'Cocina y menaje': {
            'Sartenes y ollas': ((15, 70), 1, sizes('Sartén antiadherente', ['20 cm', '24 cm', '28 cm']) + ['Juego de 3 sartenes', 'Olla a presión de 6 L', 'Batería de cocina de 7 piezas']),
            'Vajilla': ((12, 55), 1, ['Vajilla de 18 piezas', 'Juego de 6 vasos de vidrio', 'Cubertería de 24 piezas', 'Set de tazas de café']),
            'Almacenaje de cocina': ((6, 25), 2, ['Juego de 5 recipientes herméticos', 'Fiambreras de vidrio, 3 uds.', 'Botellas reutilizables, 2 uds.']),
        },
        'Decoración': {
            'Velas y aromas': ((4, 18), 3, ['Vela aromática de vainilla', 'Mikado ambientador, 100 ml', 'Juego de velas de té, 50 uds.']),
            'Marcos y cuadros': ((6, 35), 2, ['Marco de fotos 13x18', 'Marco múltiple para 6 fotos', 'Lámina decorativa enmarcada']),
        },
    }),
    'Electrónica': (10.0, False, {
        'Telefonía': {
            'Smartphones': ((120, 650), 1, sizes('Smartphone 6,5"', ['64 GB', '128 GB', '256 GB']) + sizes('Smartphone 6,7"', ['128 GB', '256 GB']) + ['Smartphone compacto 5,8", 128 GB', 'Teléfono para mayores con teclas grandes']),
            'Fundas y protectores': ((5, 20), 3, ['Funda de silicona', 'Funda tipo libro', 'Protector de pantalla de cristal templado', 'Funda resistente a golpes']),
            'Cargadores y cables': ((7, 35), 2, ['Cargador rápido USB-C de 25 W', 'Cable USB-C de 2 m', 'Batería externa de 10.000 mAh', 'Cargador inalámbrico de 15 W', 'Batería externa de 20.000 mAh']),
        },
        'Audio': {
            'Auriculares': ((15, 180), 1, ['Auriculares inalámbricos con cancelación de ruido', 'Auriculares inalámbricos deportivos', 'Auriculares de diadema plegables', 'Auriculares con cable y micrófono', 'Auriculares de conducción ósea']),
            'Altavoces Bluetooth': ((20, 120), 1, ['Altavoz Bluetooth portátil resistente al agua', 'Altavoz Bluetooth de 20 W', 'Altavoz para la ducha']),
            'Altavoces inteligentes': ((30, 110), 1, ['Altavoz inteligente con asistente de voz', 'Altavoz inteligente con pantalla de 8"', 'Altavoz inteligente compacto']),
        },
        'Wearables': {
            'Relojes inteligentes': ((40, 260), 1, ['Reloj inteligente con GPS', 'Reloj inteligente con pulsómetro', 'Reloj inteligente infantil con localizador']),
            'Pulseras de actividad': ((20, 60), 1, ['Pulsera de actividad con pantalla AMOLED', 'Pulsera de actividad resistente al agua']),
        },
        'TV y vídeo': {
            'Televisores': ((180, 900), 1, sizes('Smart TV 4K', ['43"', '50"', '55"', '65"']) + ['Smart TV Full HD 32"']),
            'Barras de sonido': ((60, 300), 1, ['Barra de sonido 2.1 con subwoofer', 'Barra de sonido compacta', 'Reproductor multimedia 4K para TV']),
        },
        'Fotografía': {
            'Cámaras deportivas': ((50, 320), 1, ['Cámara deportiva 4K con carcasa', 'Cámara instantánea', 'Trípode flexible para móvil']),
        },
    }),
    'Alimentación': (9.5, False, {
        'Café e infusiones': {
            'Café en cápsulas': ((3, 9), 6, sizes('Café en cápsulas', ['intenso, 10 uds.', 'descafeinado, 10 uds.', 'cappuccino, 8 uds.', 'lungo, 20 uds.', 'espresso, 30 uds.'])),
            'Café en grano y molido': ((4, 15), 4, ['Café en grano natural, 1 kg', 'Café molido mezcla, 250 g', 'Café molido ecológico, 250 g']),
            'Infusiones': ((2, 6), 5, ['Té verde, 20 bolsitas', 'Manzanilla, 25 bolsitas', 'Poleo menta, 25 bolsitas', 'Rooibos, 20 bolsitas']),
        },
        'Despensa': {
            'Aceite de oliva': ((8, 30), 3, ['Aceite de oliva virgen extra, 1 L', 'Aceite de oliva virgen extra, 5 L', 'Aceite de oliva suave, 1 L']),
            'Pasta y arroz': ((1, 5), 8, ['Arroz redondo, 1 kg', 'Arroz bomba, 1 kg', 'Espaguetis, 500 g', 'Macarrones integrales, 500 g']),
            'Conservas': ((2, 9), 6, ['Atún en aceite de oliva, pack de 3', 'Mejillones en escabeche', 'Tomate triturado, 800 g', 'Garbanzos cocidos, 570 g']),
        },
        'Bebidas': {
            'Agua mineral': ((2, 5), 6, ['Agua mineral, pack de 6 x 1,5 L', 'Agua con gas, pack de 6 x 1 L']),
            'Refrescos': ((3, 8), 6, ['Refresco de cola, pack de 12 latas', 'Refresco de limón, pack de 6', 'Tónica, pack de 6']),
            'Vinos': ((5, 25), 4, ['Vino tinto crianza, 75 cl', 'Vino blanco verdejo, 75 cl', 'Cava brut, 75 cl', 'Vino rosado, 75 cl']),
        },
        'Dulces y snacks': {
            'Chocolates': ((1, 6), 6, ['Chocolate negro 70 %, 100 g', 'Chocolate con leche y almendras, 150 g', 'Bombones surtidos, 200 g']),
            'Galletas': ((1, 4), 6, ['Galletas María, 800 g', 'Galletas integrales, 400 g', 'Galletas con pepitas de chocolate, 300 g']),
            'Frutos secos': ((2, 9), 5, ['Almendras tostadas, 200 g', 'Pistachos, 250 g', 'Cóctel de frutos secos, 300 g']),
        },
    }),
    'Bricolaje y reformas': (7.0, False, {
        'Herramientas eléctricas': {
            'Taladros': ((35, 180), 1, ['Taladro percutor de 750 W', 'Taladro atornillador sin cable 18 V', 'Martillo perforador SDS']),
            'Atornilladores': ((20, 90), 1, ['Atornillador eléctrico de 4 V', 'Atornillador de impacto 18 V']),
            'Sierras': ((40, 160), 1, ['Sierra de calar de 600 W', 'Sierra circular de 1.200 W', 'Multiherramienta oscilante']),
        },
        'Herramientas manuales': {
            'Juegos de herramientas': ((12, 70), 1, ['Juego de destornilladores, 12 piezas', 'Maletín de herramientas, 108 piezas', 'Juego de llaves combinadas, 8 piezas', 'Nivel de burbuja de 60 cm']),
        },
        'Iluminación': {
            'Bombillas LED': ((3, 20), 4, sizes('Bombilla LED E27', ['9 W, luz cálida', '12 W, luz fría', 'regulable, pack de 3']) + ['Bombilla inteligente wifi E27']),
            'Lámparas': ((20, 120), 1, ['Lámpara de techo LED de 24 W', 'Flexo LED de escritorio', 'Lámpara de pie de salón', 'Tira LED de 5 m']),
        },
        'Fontanería': {
            'Grifos y duchas': ((25, 150), 1, ['Grifo monomando de lavabo', 'Grifo de cocina extraíble', 'Columna de ducha termostática', 'Rociador de ducha de ahorro']),
        },
    }),
    'Electrodomésticos': (6.5, False, {
        'Pequeño electrodoméstico de cocina': {
            'Cafeteras': ((40, 280), 1, ['Cafetera de cápsulas', 'Cafetera superautomática', 'Cafetera de goteo programable', 'Cafetera espresso manual']),
            'Freidoras de aire': ((50, 160), 1, sizes('Freidora de aire', ['de 4 L', 'de 6 L', 'doble de 9 L'])),
            'Batidoras y robots': ((25, 480), 1, ['Batidora de mano de 1.000 W', 'Batidora de vaso', 'Robot de cocina multifunción', 'Amasadora de repostería']),
        },
        'Cuidado personal': {
            'Secadores y planchas': ((20, 110), 1, ['Secador de pelo iónico de 2.200 W', 'Plancha de pelo de cerámica', 'Moldeador de rizos']),
            'Afeitadoras': ((25, 140), 1, ['Afeitadora eléctrica rotativa', 'Recortadora de barba', 'Depiladora de luz pulsada']),
        },
        'Limpieza del hogar con motor': {
            'Aspiradoras': ((60, 350), 1, ['Aspiradora escoba sin cable', 'Aspiradora sin bolsa', 'Aspiradora de mano']),
            'Robots aspiradores': ((150, 600), 1, ['Robot aspirador con mapeo láser', 'Robot aspirador y friegasuelos', 'Robot aspirador básico']),
        },
        'Climatización': {
            'Ventiladores': ((25, 120), 1, ['Ventilador de pie de 40 cm', 'Ventilador de torre', 'Ventilador de techo con luz']),
            'Calefactores': ((20, 140), 1, ['Calefactor cerámico de 2.000 W', 'Radiador de aceite de 9 elementos', 'Emisor térmico de bajo consumo']),
        },
    }),
    'Informática': (4.2, False, {
        'Portátiles y tablets': {
            'Portátiles': ((350, 1300), 1, sizes('Portátil 15,6"', ['8 GB, SSD 256 GB', '16 GB, SSD 512 GB']) + sizes('Portátil ultraligero 14"', ['16 GB, SSD 512 GB', '16 GB, SSD 1 TB']) + ['Portátil gaming 16", 32 GB']),
            'Tablets': ((120, 600), 1, sizes('Tablet 10,5"', ['64 GB', '128 GB']) + ['Tablet infantil 8" con funda', 'Libro electrónico 6"']),
        },
        'Periféricos': {
            'Ratones y teclados': ((10, 90), 1, ['Ratón inalámbrico', 'Ratón ergonómico vertical', 'Teclado inalámbrico silencioso', 'Teclado mecánico retroiluminado', 'Kit de teclado y ratón inalámbricos']),
            'Monitores': ((110, 450), 1, sizes('Monitor', ['24" Full HD', '27" QHD', '32" 4K']) + ['Monitor curvo 34"']),
            'Webcams y accesorios': ((15, 80), 1, ['Webcam Full HD con micrófono', 'Soporte elevador para portátil', 'Hub USB-C 7 en 1']),
        },
        'Almacenamiento': {
            'Discos SSD': ((35, 160), 1, sizes('Disco SSD', ['interno de 500 GB', 'interno de 1 TB', 'externo de 1 TB', 'externo de 2 TB'])),
            'Memorias USB y tarjetas': ((6, 35), 2, ['Memoria USB de 64 GB', 'Memoria USB de 128 GB', 'Tarjeta microSD de 128 GB', 'Tarjeta microSD de 256 GB']),
        },
        'Impresión': {
            'Impresoras': ((60, 280), 1, ['Impresora multifunción de tinta wifi', 'Impresora láser monocromo', 'Impresora multifunción con depósitos de tinta']),
            'Tinta y papel': ((8, 45), 3, ['Pack de cartuchos de tinta negra y color', 'Tóner negro compatible', 'Papel A4 de 80 g, 500 hojas']),
        },
    }),
    'Mascotas': (2.8, False, {
        'Perros': {
            'Pienso para perros': ((15, 60), 2, sizes('Pienso para perros', ['adultos, 12 kg', 'cachorros, 3 kg', 'razas pequeñas, 4 kg', 'senior, 7,5 kg'])),
            'Snacks y juguetes para perros': ((3, 18), 3, ['Snacks dentales para perros, 28 uds.', 'Pelota resistente para perros', 'Cuerda de juego para perros', 'Huesos masticables, 10 uds.']),
            'Paseo para perros': ((8, 35), 1, ['Arnés acolchado para perros', 'Correa extensible de 5 m', 'Bolsas para excrementos, 300 uds.']),
        },
        'Gatos': {
            'Pienso para gatos': ((10, 45), 2, sizes('Pienso para gatos', ['adultos, 4 kg', 'esterilizados, 10 kg', 'gatitos, 1,5 kg'])),
            'Arena para gatos': ((5, 18), 3, ['Arena aglomerante, 10 L', 'Arena de sílice, 5 L', 'Arena vegetal, 12 L']),
        },
    }),
    'Deporte': (2.2, True, {
        'Fitness': {
            'Material de fitness': ((10, 90), 1, ['Esterilla de yoga de 6 mm', 'Juego de mancuernas de 10 kg', 'Bandas elásticas de resistencia, 5 uds.', 'Rodillo de espuma', 'Comba de velocidad']),
            'Nutrición deportiva': ((12, 45), 2, ['Proteína de suero sabor chocolate, 1 kg', 'Barritas de proteínas, 12 uds.', 'Bebida isotónica en polvo, 500 g']),
        },
        'Ciclismo': {
            'Accesorios de ciclismo': ((12, 70), 1, ['Casco de ciclismo con luz', 'Luces LED para bicicleta', 'Candado en U para bicicleta', 'Bomba de mano para bicicleta']),
        },
        'Running y montaña': {
            'Calzado deportivo': ((40, 130), 1, ['Zapatillas de running para hombre', 'Zapatillas de running para mujer', 'Zapatillas de trail', 'Botas de montaña impermeables']),
            'Mochilas y accesorios': ((12, 80), 1, ['Mochila de montaña de 30 L', 'Bastones de trekking, 2 uds.', 'Cinturón de running', 'Botella térmica de 750 ml']),
        },
    }),
    'Parafarmacia': (2.1, False, {
        'Vitaminas y suplementos': {
            'Vitaminas y suplementos': ((6, 28), 3, ['Multivitamínico, 60 comprimidos', 'Vitamina D3, 90 cápsulas', 'Magnesio, 60 comprimidos', 'Colágeno con ácido hialurónico, 30 sobres', 'Omega 3, 60 perlas']),
        },
        'Botiquín': {
            'Botiquín': ((3, 30), 3, ['Tiritas surtidas, 40 uds.', 'Termómetro digital', 'Gasas estériles, 25 uds.', 'Tensiómetro de brazo', 'Suero fisiológico, 30 monodosis']),
        },
        'Higiene bucal': {
            'Higiene bucal': ((3, 90), 3, ['Pasta de dientes blanqueadora, 75 ml', 'Pasta de dientes para encías, 75 ml', 'Colutorio sin alcohol, 500 ml', 'Cepillo de dientes eléctrico', 'Recambios para cepillo eléctrico, 4 uds.', 'Irrigador bucal']),
        },
        'Protección solar': {
            'Protección solar': ((8, 25), 2, ['Protector solar SPF 50, 200 ml', 'Protector solar infantil SPF 50+, 200 ml', 'Protector solar facial SPF 50, 50 ml', 'Aftersun, 400 ml']),
        },
    }),
    'Moda': (1.2, True, {
        'Ropa de mujer': {
            'Ropa de mujer': ((10, 50), 2, ['Camiseta básica de algodón de mujer', 'Vestido midi estampado', 'Jersey de punto de mujer', 'Vaquero de tiro alto']),
        },
        'Ropa de hombre': {
            'Ropa de hombre': ((10, 55), 2, ['Camiseta básica de algodón de hombre', 'Pantalón chino de hombre', 'Sudadera con capucha', 'Camisa de lino de hombre']),
        },
        'Calzado y complementos': {
            'Calzado': ((25, 80), 1, ['Zapatillas urbanas de lona', 'Botines de piel', 'Sandalias planas']),
            'Complementos': ((10, 60), 1, ['Bolso bandolera', 'Gafas de sol polarizadas', 'Cartera de piel', 'Bufanda de punto']),
        },
    }),
    'Libros': (0.6, False, {
        'Novela': {
            'Novela negra': ((10, 22), 1, ['El caso del faro (novela negra)', 'Niebla en el puerto (novela negra)', 'La última llamada (thriller)']),
            'Novela histórica': ((12, 24), 1, ['La ruta de la seda (novela histórica)', 'El taller del impresor (novela histórica)']),
        },
        'Infantil y juvenil': {
            'Cuentos ilustrados': ((8, 18), 2, ['Cuentos para dormir (libro ilustrado)', 'Mi primer atlas (libro infantil)', 'El dragón que no sabía volar (cuento)']),
        },
        'Cocina': {
            'Libros de recetas': ((14, 30), 1, ['Recetas de cocina mediterránea', 'Cocina fácil para cada día', 'Repostería casera']),
        },
    }),
    'Jardín': (0.6, True, {
        'Riego': {
            'Riego': ((8, 60), 1, ['Manguera extensible de 30 m', 'Programador de riego digital', 'Pistola de riego multifunción', 'Kit de riego por goteo']),
        },
        'Mobiliario de exterior': {
            'Mobiliario de exterior': ((25, 180), 1, ['Silla de jardín plegable', 'Sombrilla de 2,5 m', 'Tumbona de aluminio', 'Set de mesa y 4 sillas de exterior']),
        },
        'Plantas y semillas': {
            'Plantas y semillas': ((3, 25), 3, ['Kit de semillas de huerto urbano', 'Sustrato universal, 50 L', 'Abono para plantas verdes, 1 L', 'Maceta autorriego']),
        },
    }),
    'Motor': (0.3, False, {
        'Accesorios para coche': {
            'Accesorios para coche': ((8, 45), 1, ['Soporte de móvil para coche', 'Cargador de coche USB doble', 'Aspirador de mano para coche', 'Organizador para maletero']),
        },
        'Mantenimiento del coche': {
            'Mantenimiento del coche': ((10, 50), 2, ['Aceite de motor 5W30, 5 L', 'Escobillas limpiaparabrisas, 2 uds.', 'Líquido limpiaparabrisas, 5 L', 'Compresor de aire portátil']),
        },
    }),
    'Ocio': (0.3, False, {
        'Juegos de mesa': {
            'Juegos de mesa': ((15, 45), 1, ['Juego de mesa de estrategia', 'Juego de cartas para fiestas', 'Juego de mesa cooperativo']),
            'Puzles': ((10, 25), 1, ['Puzle de 1.000 piezas paisaje', 'Puzle de 1.500 piezas ciudad', 'Puzle 3D de monumento']),
        },
        'Instrumentos musicales': {
            'Instrumentos musicales': ((30, 150), 1, ['Ukelele soprano con funda', 'Guitarra clásica 4/4', 'Teclado electrónico de 61 teclas']),
        },
    }),
    'Equipamiento': (0.05, False, {
        'Material de oficina': {
            'Mobiliario de oficina': ((60, 220), 1, ['Silla de oficina ergonómica', 'Mesa elevable eléctrica', 'Destructora de papel']),
        },
    }),
}

MANAGERS = {
    'Infantil y bebé': 'Lucía Navarro', 'Moda': 'Lucía Navarro', 'Libros': 'Lucía Navarro',
    'Electrónica': 'Javier Ortega', 'Informática': 'Javier Ortega', 'Ocio': 'Javier Ortega', 'Equipamiento': 'Javier Ortega',
    'Belleza': 'Marta Ibáñez', 'Parafarmacia': 'Marta Ibáñez',
    'Hogar': 'Sergio Campos', 'Electrodomésticos': 'Sergio Campos', 'Bricolaje y reformas': 'Sergio Campos',
    'Jardín': 'Sergio Campos', 'Motor': 'Sergio Campos',
    'Alimentación': 'Elena Vidal', 'Mascotas': 'Elena Vidal', 'Deporte': 'Elena Vidal',
}

PLATFORMS = [('Android', 38), ('Web (ordenador)', 29), ('iOS', 22), ('Web móvil', 11)]
PAYMENT_METHODS = [('Tarjeta', 52), ('PayPal', 18), ('Bizum', 15), ('Contra reembolso', 15)]
DELIVERY_SERVICES = [('Envíos Rayo', 40), ('Ruta Exprés', 39), ('Mensajería Norte', 21)]
# relative orders per month: January and July sales, Black Friday (November) and Christmas
MONTH_FACTOR = {1: 1.05, 2: 0.85, 3: 0.9, 4: 0.92, 5: 0.95, 6: 0.97, 7: 1.0, 8: 0.8, 9: 0.95, 10: 1.0, 11: 1.4, 12: 1.45}
HOUR_WEIGHTS = [1, 0.6, 0.3, 0.2, 0.2, 0.3, 0.8, 1.6, 2.4, 3.2, 3.8, 4.2, 4.4, 4.0, 3.6, 3.4, 3.5, 3.8, 4.2, 4.8, 5.4, 5.8, 4.8, 2.6]
WEEKDAY_WEIGHTS = [1.1, 1.05, 1.0, 1.0, 0.95, 0.85, 1.05]  # Monday..Sunday


def weighted(rng, pairs):
    return rng.choices([p[0] for p in pairs], weights=[p[1] for p in pairs])[0]


def month_list():
    year, month = FIRST_MONTH
    months = []
    while (year, month) <= LAST_MONTH:
        months.append((year, month))
        month += 1
        if month > 12:
            year, month = year + 1, 1
    return months


def point_in_ring(lat, lon, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        lat_i, lon_i = ring[i]
        lat_j, lon_j = ring[j]
        if (lon_i > lon) != (lon_j > lon) and lat < (lat_j - lat_i) * (lon - lon_i) / (lon_j - lon_i) + lat_i:
            inside = not inside
        j = i
    return inside


def random_point_in(rng, rings):
    # the biggest ring (by its points) holds most of the province
    ring = max(rings, key=len)
    lats = [p[0] for p in ring]
    lons = [p[1] for p in ring]
    for _ in range(500):
        lat = rng.uniform(min(lats), max(lats))
        lon = rng.uniform(min(lons), max(lons))
        if point_in_ring(lat, lon, ring):
            return lat, lon
    return sum(lats) / len(lats), sum(lons) / len(lons)


def sql_text(value):
    return "'" + str(value).replace("'", "''") + "'"


def sql_value(value):
    if isinstance(value, bool):
        return "'t'" if value else "'f'"
    if isinstance(value, (int, float)):
        return repr(value)
    if isinstance(value, datetime):
        return sql_text(value.strftime('%Y-%m-%d %H:%M:%S') + '+00')
    return sql_text(value)


def build_products(rng):
    products = []  # (l1, l2, l3, name, price, max quantity, weight)
    for l1, (l1_weight, seasonal, level2) in CATALOGUE.items():
        l3_items = [(l2, l3, spec) for l2, level3 in level2.items() for l3, spec in level3.items()]
        for l2, l3, ((low, high), max_qty, names) in l3_items:
            for name in names:
                # cheaper products sell more often
                price = round(rng.uniform(low, high), 2)
                popularity = rng.lognormvariate(0, 0.8) * (high / price) ** 0.5
                products.append((l1, l2, l3, name, price, max_qty, seasonal,
                                 l1_weight * popularity / len(l3_items) / len(names)))
    return products


def build_customers(rng, months):
    cities = []  # (province, zone, city, lat, lon, group, weight)
    provinces = json.load(open(os.path.join(HERE, 'provincias.json'), encoding='utf-8'))
    for province, (zone, population, towns) in PROVINCES.items():
        # e-commerce is a bit more urban than the population
        listed = 0
        for town, lat, lon, thousands in towns:
            weight = thousands * (1.15 if thousands > 300 else 1.0)
            cities.append((province, zone, town, lat, lon, population_group(thousands), weight, None))
            listed += thousands
        rest = max(population - listed, population * 0.15)
        cities.append((province, zone, None, None, None, None, rest * 0.85, provinces[province]))

    weights_month = []
    for index, (year, month) in enumerate(months):
        growth = 1 + 0.035 * index
        weights_month.append(MONTH_FACTOR[month] * growth)

    customers = []
    for number in range(CUSTOMERS):
        province, zone, town, lat, lon, group, _, rings = rng.choices(cities, weights=[c[6] for c in cities])[0]
        if town is None:
            lat, lon = random_point_in(rng, rings)
            town = f'Otros municipios de {province}'
            group = 'Menos de 10.000' if rng.random() < 0.6 else 'De 10.000 a 50.000'
        else:
            # about 2 km around the town centre: a street address
            lat += rng.gauss(0, 0.012)
            lon += rng.gauss(0, 0.015)
        if rng.random() < 0.015:
            group = 'Otros'
        customers.append({
            'id': f'C{100000 + number * 7 + rng.randint(0, 6)}',
            'province': province, 'zone': zone, 'city': town, 'group': group,
            'point': f'[{lat:.5f}, {lon:.5f}]',
            'platform': weighted(rng, PLATFORMS),
            'payment': weighted(rng, PAYMENT_METHODS),
            'first_month': rng.choices(range(len(months)), weights=weights_month)[0],
            'loyalty': rng.betavariate(1.3, 3.5),
        })
    return customers


def random_datetime(rng, year, month, black_friday):
    days = calendar.monthrange(year, month)[1]
    day_weights = []
    for day in range(1, days + 1):
        weight = WEEKDAY_WEIGHTS[datetime(year, month, day).weekday()]
        if month == 11 and black_friday - 3 <= day <= black_friday + 3:
            weight *= 3.5
        if month == 12 and 1 <= day <= 22:
            weight *= 1.4
        if month in (1, 7) and day <= 10:
            weight *= 1.6
        day_weights.append(weight)
    day = rng.choices(range(1, days + 1), weights=day_weights)[0]
    hour = rng.choices(range(24), weights=HOUR_WEIGHTS)[0]
    return datetime(year, month, day, hour, rng.randint(0, 59), rng.randint(0, 59))


def black_friday_day(year):
    # the fourth Friday of November
    fridays = [day for day in range(1, 31) if datetime(year, 11, day).weekday() == 4]
    return fridays[3]


def generate():
    rng = random.Random(SEED)
    months = month_list()
    products = build_products(rng)
    product_weights = [p[7] for p in products]
    customers = build_customers(rng, months)
    last_day = datetime(*LAST_MONTH, calendar.monthrange(*LAST_MONTH)[1], 23, 59, 59)

    orders = []
    order_number = 4100000
    for customer in customers:
        active = [customer['first_month']]
        for index in range(customer['first_month'] + 1, len(months)):
            age = index - customer['first_month']
            chance = customer['loyalty'] * (0.55 * 0.93 ** age + 0.08) * MONTH_FACTOR[months[index][1]]
            if rng.random() < chance:
                active.append(index)
        for index in active:
            year, month = months[index]
            for _ in range(1 if rng.random() < 0.82 else 2):
                created = random_datetime(rng, year, month, black_friday_day(year))
                l1, l2, l3, name, price, max_qty, seasonal, _ = rng.choices(products, weights=product_weights)[0]
                quantity = 1 if max_qty == 1 else min(max_qty, 1 + int(rng.expovariate(1.1)))
                discount = 0.85 if (month == 11 and created.day >= black_friday_day(year) - 3) else 1.0
                amount = round(price * quantity * discount * rng.uniform(0.97, 1.03), 2)
                service = weighted(rng, DELIVERY_SERVICES)
                platform = customer['platform'] if rng.random() < 0.85 else weighted(rng, PLATFORMS)
                if rng.random() < 0.001:
                    platform = 'Desconocida'
                payment = customer['payment'] if rng.random() < 0.8 else weighted(rng, PAYMENT_METHODS)
                days = {'Envíos Rayo': 1.2, 'Ruta Exprés': 1.8, 'Mensajería Norte': 2.6}[service]
                if customer['zone'] == 'Este' and customer['province'] == 'Baleares':
                    days += 1.5
                delivered_at = created + timedelta(hours=max(14, rng.gammavariate(3, days * 8)))
                cancel = 0.16 + (0.08 if payment == 'Contra reembolso' else 0) + (0.04 if price > 300 else 0)
                if delivered_at > last_day:
                    status = rng.choice(['En reparto', 'En reparto', 'Listo para recoger', 'En preparación'])
                elif rng.random() < cancel:
                    status = 'Cancelado'
                    delivered_at = created
                else:
                    status = 'Entregado'
                order_number += rng.randint(1, 9)
                orders.append({
                    'amount': amount, 'category_name_level_1': l1, 'category_name_level_2': l2,
                    'category_name_level_3': l3, 'model_name': name,
                    'order_buyer_region_name': customer['zone'],
                    'order_buyer_region_population_group': customer['group'],
                    'order_delivery_region_province_name': customer['province'],
                    'order_buyer_region_province_polygon': customer['province'],
                    'order_creation_date': created,
                    'order_delivery_attribute_delivery_service_name': service,
                    'order_delivery_datetime': delivered_at,
                    'order_id': f'P{order_number}',
                    'order_multiorder_order_count': 1 if rng.random() < 0.9 else rng.randint(2, 3),
                    'order_order_status': status,
                    'order_payment_method': payment,
                    'order_payment_type': 'Pago a la entrega' if payment == 'Contra reembolso' else 'Pago por adelantado',
                    'order_platform': platform,
                    'quantity': quantity,
                    'sku_is_seasonal_flag': seasonal or (l1 == 'Infantil y bebé' and l2 == 'Juguetes y juegos'),
                    'user_id': customer['id'],
                    'order_buyer_city_name': customer['city'],
                    'order_buyer_city_point': customer['point'],
                })
    orders.sort(key=lambda order: order['order_creation_date'])

    # monthly sales plan of every manager: what they sold, give or take
    plans = []
    sold = {}
    for order in orders:
        if order['order_order_status'] == 'Cancelado':
            continue
        key = (order['order_creation_date'].year, order['order_creation_date'].month,
               MANAGERS[order['category_name_level_1']])
        sold[key] = sold.get(key, 0) + order['amount']
    for (year, month, manager), amount in sorted(sold.items()):
        plans.append((datetime(year, month, 1), manager, int(round(amount * rng.uniform(0.9, 1.12), -1))))
    return orders, plans


ORDER_COLUMNS = [
    ('amount', 'DECIMAL'), ('category_name_level_1', 'TEXT'), ('category_name_level_2', 'TEXT'),
    ('category_name_level_3', 'TEXT'), ('model_name', 'TEXT'), ('order_buyer_region_name', 'TEXT'),
    ('order_buyer_region_population_group', 'TEXT'), ('order_delivery_region_province_name', 'TEXT'),
    ('order_buyer_region_province_polygon', 'TEXT'), ('order_creation_date', 'TIMESTAMPTZ'),
    ('order_delivery_attribute_delivery_service_name', 'TEXT'), ('order_delivery_datetime', 'TIMESTAMPTZ'),
    ('order_id', 'TEXT PRIMARY KEY'), ('order_multiorder_order_count', 'INTEGER'), ('order_order_status', 'TEXT'),
    ('order_payment_method', 'TEXT'), ('order_payment_type', 'TEXT'), ('order_platform', 'TEXT'),
    ('quantity', 'INTEGER'), ('sku_is_seasonal_flag', 'BOOLEAN'), ('user_id', 'TEXT'),
    ('order_buyer_city_name', 'TEXT'), ('order_buyer_city_point', 'TEXT'),
]


def ring_area(ring):
    return abs(sum(a[1] * b[0] - b[1] * a[0] for a, b in zip(ring, ring[1:] + ring[:1]))) / 2


def inside(point, ring):
    lat, lon = point
    result = False
    for (lat1, lon1), (lat2, lon2) in zip(ring, ring[1:] + ring[:1]):
        if (lat1 > lat) != (lat2 > lat) and lon < (lon2 - lon1) * (lat - lat1) / (lat2 - lat1) + lon1:
            result = not result
    return result


def map_rings(rings):
    """A geopolygon is one outline with holes: the largest part and the rings inside it (enclaves
    of another province, such as Treviño in Álava). Islands and exclaves are left out of the map."""
    outer = max(rings, key=ring_area)
    return [outer] + [ring for ring in rings if ring is not outer and inside(ring[0], outer)]


def polygon_text(rings):
    return '[' + ', '.join('[' + ', '.join(f'[{lat}, {lon}]' for lat, lon in ring) + ']' for ring in rings) + ']'


def write_sql(orders, plans, path):
    provinces = json.load(open(os.path.join(HERE, 'provincias.json'), encoding='utf-8'))
    out = []
    out.append('-- Demo data of Sumgrey Data: a fictitious Spanish online shop.\n'
               '-- Generated by generate_demo_data.py; do not edit by hand.\n'
               '-- Province boundaries: Instituto Geografico Nacional (CC BY 4.0), through es-atlas.\n')
    out.append('CREATE TABLE IF NOT EXISTS public.managers (\n    category_name_level_1 TEXT PRIMARY KEY,\n'
               '    manager TEXT NOT NULL\n);\n')
    columns = ',\n'.join(f'    {name} {kind}' + ('' if 'PRIMARY' in kind else ' NOT NULL') for name, kind in ORDER_COLUMNS)
    out.append(f'CREATE TABLE IF NOT EXISTS public.orders (\n{columns}\n);\n')
    out.append('CREATE TABLE IF NOT EXISTS public.plan_managers (\n    date TIMESTAMPTZ NOT NULL,\n'
               '    manager TEXT NOT NULL,\n    plan INTEGER NOT NULL\n);\n'
               'ALTER TABLE public.plan_managers DROP CONSTRAINT IF EXISTS plan_managers_pkey;\n'
               'ALTER TABLE public.plan_managers ADD PRIMARY KEY (date,manager,plan);\n')
    out.append('CREATE TABLE IF NOT EXISTS public.geo_polygons (\n    order_buyer_region_province_name TEXT PRIMARY KEY,\n'
               '    order_buyer_region_province_polygon TEXT NOT NULL\n);\n')

    rows = ',\n'.join(f'({sql_text(l1)}, {sql_text(manager)})' for l1, manager in MANAGERS.items())
    out.append('INSERT INTO public.managers ("category_name_level_1", "manager") VALUES\n'
               f'{rows}\nON CONFLICT (category_name_level_1) DO NOTHING;\n')

    names = ', '.join(f'"{name}"' for name, _ in ORDER_COLUMNS)
    for start in range(0, len(orders), 500):
        chunk = orders[start:start + 500]
        rows = ',\n'.join('(' + ', '.join(sql_value(order[name]) for name, _ in ORDER_COLUMNS) + ')' for order in chunk)
        out.append(f'INSERT INTO public.orders ({names}) VALUES\n{rows}\nON CONFLICT (order_id) DO NOTHING;\n')

    rows = ',\n'.join(f'({sql_value(date)}, {sql_text(manager)}, {plan})' for date, manager, plan in plans)
    out.append('INSERT INTO public.plan_managers ("date", "manager", "plan") VALUES\n'
               f'{rows}\nON CONFLICT DO NOTHING;\n')

    rows = ',\n'.join(f'({sql_text(name)}, {sql_text(polygon_text(map_rings(rings)))})'
                      for name, rings in provinces.items())
    out.append('INSERT INTO public.geo_polygons ("order_buyer_region_province_name", "order_buyer_region_province_polygon") VALUES\n'
               f'{rows}\nON CONFLICT (order_buyer_region_province_name) DO NOTHING;\n')

    with open(path, 'w', encoding='utf-8', newline='\n') as handle:
        handle.write('\n'.join(out))


def main():
    orders, plans = generate()
    write_sql(orders, plans, os.path.join(HERE, 'demo-data.sql'))
    statuses = {}
    for order in orders:
        statuses[order['order_order_status']] = statuses.get(order['order_order_status'], 0) + 1
    total = sum(order['amount'] for order in orders)
    print(f'{len(orders)} orders, {len({o["user_id"] for o in orders})} customers, '
          f'{len({o["model_name"] for o in orders})} products, {total:,.0f} EUR, {len(plans)} plan rows')
    print(statuses)


if __name__ == '__main__':
    main()
