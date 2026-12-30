export {};

function isWaterGraphic(graphicLayer1: number) {
    return (
        (graphicLayer1 >= 1505 && graphicLayer1 <= 1520) ||
        (graphicLayer1 >= 5665 && graphicLayer1 <= 5680) ||
        (graphicLayer1 >= 13547 && graphicLayer1 <= 13562) ||
        (graphicLayer1 >= 36563 && graphicLayer1 <= 36578) ||
        // El agua de cada mazmorra (graficos.agua en su leyenda.json).
        (graphicLayer1 >= 43857 && graphicLayer1 <= 43968)
    );
}

// Las orillas de esas aguas: van en la capa 2 y la baldosa sigue siendo agua.
function isShoreGraphic(graphicLayer2: number) {
    return (
        (graphicLayer2 >= 43969 && graphicLayer2 <= 44297) ||
        // Donde el agua baja de la Gruta del Abisal se hace honda.
        (graphicLayer2 >= 56919 && graphicLayer2 <= 56965)
    );
}

function isWaterTileGraphics(graphicLayer1: number, graphicLayer2: number) {
    return isWaterGraphic(graphicLayer1) && (!graphicLayer2 || isShoreGraphic(graphicLayer2));
}

module.exports = {
    isWaterGraphic,
    isWaterTileGraphics,
};
