package com.adrifit.backend.photo.domain;

/**
 * Pose of a progress photo: Frontal, Perfil derecho, Perfil izquierdo, Espalda and Libre (OTHER).
 * SIDE is the single "Perfil" of before (photos sent before the two profiles existed).
 */
public enum PhotoPose {
    FRONT,
    SIDE_RIGHT,
    SIDE_LEFT,
    BACK,
    OTHER,
    SIDE
}
