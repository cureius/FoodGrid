package com.foodgrid.auth.repo;

import com.foodgrid.auth.model.PasswordResetChallenge;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

@ApplicationScoped
public class PasswordResetChallengeRepository implements PanacheRepositoryBase<PasswordResetChallenge, String> {
}
